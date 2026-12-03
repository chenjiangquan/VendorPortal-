-- Support conversations have a real administrator as recipient, never a synthetic vendor.
alter table public.inbox_threads alter column vendor_id drop not null,
  add column admin_id uuid references public.profiles(id) on delete cascade,
  add column brand_key text,
  add column brand_name text,
  add constraint inbox_one_recipient check (num_nonnulls(vendor_id,admin_id)=1),
  add constraint inbox_support_brand check ((admin_id is not null)=(brand_key is not null) and (admin_id is not null)=(brand_name is not null)),
  add constraint inbox_buyer_admin_brand unique (buyer_id,admin_id,brand_key);
create index inbox_admin_threads on public.inbox_threads(admin_id) where admin_id is not null;
alter table public.inbox_messages drop constraint inbox_messages_sender_check,
  add constraint inbox_messages_sender_check check (sender in ('buyer','vendor','admin'));

create or replace function public.message_box(actor uuid, side text, task text, peer uuid default null,
  note text default null, card jsonb default null, cursor_id bigint default null, search_term text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  factory uuid;
  support uuid;
  via_support boolean := false;
  seller_name text;
  seller_key text;
  t public.inbox_threads;
  result jsonb;
  recipient text;
begin
  if actor is null or side not in ('buyer','vendor','admin') or side is null then raise exception 'Forbidden' using errcode='42501'; end if;
  select p.id into support from public.app_settings s join public.profiles p
    on s.value=to_jsonb(p.id::text) and p.role='admin' where s.key='message_support_admin_id';
  if side='admin' then
    if actor is distinct from support then raise exception 'Forbidden' using errcode='42501'; end if;
    via_support:=true;
  elsif side='vendor' then
    select id into factory from public.vendors where user_id=actor and status='active';
    if factory is null then raise exception 'Forbidden' using errcode='42501'; end if;
  end if;

  if task='contact' and side='buyer' then
    select jsonb_build_object('id',id,'name',brand_name) into result from public.inbox_threads
      where id=peer and buyer_id=actor and admin_id=support;
    if found then return result; end if;
    select jsonb_build_object('id',v.id,'name',v.company_name) into strict result
      from public.vendors v where v.id=peer and v.status='active';
    return result;
  end if;
  if task='directory' and side='buyer' then
    select jsonb_agg(to_jsonb(v)) into result from (
      select id, company_name as name from public.vendors where status='active'
      and strpos(lower(company_name),lower(coalesce(search_term,'')))>0 order by company_name,id limit 50
    ) v;
    return coalesce(result,'[]');
  end if;

  if card is not null then
    if side<>'buyer' then raise exception 'Forbidden' using errcode='42501'; end if;
    -- Prefer the portal's product mapping. Older Shopify listings may only have a seller name.
    begin
      select v.id into strict factory from public.vendors v where v.status='active' and
        (case when exists(select 1 from public.vendor_products p where p.shopify_product_gid=card->>'gid')
          then exists(select 1 from public.vendor_products p where p.shopify_product_gid=card->>'gid' and p.vendor_id=v.id)
          else nullif(trim(card->>'seller'),'') is not null and lower(trim(coalesce(nullif(v.shopify_vendor_name,''),v.company_name)))=lower(trim(card->>'seller')) end);
    exception when no_data_found or too_many_rows then
      if support is null then raise; end if;
      via_support:=true;
      seller_name:=nullif(trim(card->>'seller'),'');
      seller_key:=coalesce('brand:'||lower(seller_name),'product:'||(card->>'gid'));
      -- Reserve a private contact ID for this buyer and brand. Empty chats stay off both inbox lists.
      insert into public.inbox_threads(buyer_id,admin_id,brand_key,brand_name)
        values(actor,support,seller_key,coalesce(seller_name,card->>'title')) on conflict (buyer_id,admin_id,brand_key) do nothing;
      select * into strict t from public.inbox_threads where buyer_id=actor and admin_id=support and brand_key=seller_key;
    end;
    if peer is not null and peer<>(case when via_support then t.id else factory end) then raise exception 'Product belongs to a different supplier' using errcode='22023'; end if;
    peer:=case when via_support then t.id else factory end;
    card:=card-'seller'-'gid';
    if task='resolve' then
      if via_support then return jsonb_build_object('id',t.id,'name',t.brand_name,'product',card); end if;
      return (select jsonb_build_object('id',id,'name',company_name,'product',card) from public.vendors where id=peer);
    end if;
  end if;

  if task='unread' then
    return (select to_jsonb(count(*)) from public.inbox_threads it join public.inbox_messages m on m.thread_id=it.id
      where (side='buyer' and it.buyer_id=actor and m.sender<>'buyer' and m.id>it.buyer_read)
      or (((side='vendor' and it.vendor_id=factory) or (side='admin' and it.admin_id=actor)) and m.sender='buyer' and m.id>it.vendor_read));
  end if;
  if task='threads' then
    select jsonb_agg(to_jsonb(s) order by s.latest_id desc) into result from (
      select case when it.admin_id is not null then it.id when side='buyer' then v.id else it.buyer_id end as id,
        case when side='buyer' then coalesce(v.company_name,it.brand_name)
          when side='admin' then it.brand_name||' / Buyer '||left(it.buyer_id::text,8) else 'Buyer '||left(it.buyer_id::text,8) end as name,
        m.body as preview,case when side='buyer' and m.sender='admin' then 'vendor' else m.sender end as sender,m.id as latest_id,m.created_at,
        (select count(*) from public.inbox_messages u where u.thread_id=it.id and u.sender<>side
          and u.id>case when side='buyer' then it.buyer_read else it.vendor_read end) as unread
      from public.inbox_threads it left join public.vendors v on v.id=it.vendor_id
      cross join lateral (select * from public.inbox_messages where thread_id=it.id order by id desc limit 1) m
      where (side='buyer' and it.buyer_id=actor) or (side='vendor' and it.vendor_id=factory) or (side='admin' and it.admin_id=actor)
    ) s;
    return coalesce(result,'[]');
  end if;
  if side='buyer' then
    select * into t from public.inbox_threads where id=peer and buyer_id=actor and admin_id=support;
    via_support:=found;
    if not via_support then factory:=peer; end if;
    if not via_support and not exists(select 1 from public.vendors where id=factory and status='active') then
      raise exception 'Supplier unavailable' using errcode='22023';
    end if;
  end if;
  if task='send' then
    if length(trim(coalesce(note,''))) not between 1 and 4000 then raise exception 'Invalid message' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
    if (select count(*) from public.inbox_messages m join public.inbox_threads it on it.id=m.thread_id
        where m.created_at>now()-interval '1 minute' and m.sender=side
        and ((side='buyer' and it.buyer_id=actor) or (side='vendor' and it.vendor_id=factory) or (side='admin' and it.admin_id=actor)))>=15 then
      raise exception 'Please wait a minute before sending another message' using errcode='P0429';
    end if;
    if side='buyer' and not via_support then
      insert into public.inbox_threads(buyer_id,vendor_id) values(actor,factory) on conflict do nothing;
    end if;
  end if;
  if side='admin' then
    select * into t from public.inbox_threads where id=peer and admin_id=actor;
  elsif not via_support then
    select * into t from public.inbox_threads where vendor_id=factory and buyer_id=case when side='buyer' then actor else peer end;
  end if;
  if t.id is null and side<>'buyer' then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  if task='history' then
    select jsonb_agg(to_jsonb(s) order by id) into result from
      (select id,case when side='buyer' and sender='admin' then 'vendor' else sender end as sender,body,product,created_at from public.inbox_messages where thread_id=t.id
       and (cursor_id is null or id<cursor_id) order by id desc limit 50) s;
    return coalesce(result,'[]');
  elsif task='read' then
    if exists(select 1 from public.inbox_messages where thread_id=t.id and id=cursor_id) then
      update public.inbox_threads set buyer_read=case when side='buyer' then greatest(buyer_read,cursor_id) else buyer_read end,
        vendor_read=case when side<>'buyer' then greatest(vendor_read,cursor_id) else vendor_read end where id=t.id;
    end if;
    return 'true';
  elsif task='send' then
    -- Serialize opposite-side sends before allocating message IDs and read cursors.
    perform 1 from public.inbox_threads where id=t.id for update;
    insert into public.inbox_messages(thread_id,sender,body,product) values(t.id,side,trim(note),card)
      returning jsonb_build_object('id',id) into result;
    if side='buyer' and via_support then select email into recipient from auth.users where id=support;
    elsif side='buyer' then select email into recipient from public.vendors where id=factory;
    else select email into recipient from auth.users where id=t.buyer_id; end if;
    return result||jsonb_build_object('recipient',recipient,'support',via_support,'contact',case when via_support then t.id when side='buyer' then t.buyer_id else t.vendor_id end);
  end if;
  raise exception 'Invalid operation' using errcode='22023';
end $$;
revoke all on function public.message_box(uuid,text,text,uuid,text,jsonb,bigint,text) from public,anon,authenticated;
grant execute on function public.message_box(uuid,text,text,uuid,text,jsonb,bigint,text) to service_role;
