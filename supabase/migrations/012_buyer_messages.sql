create table public.inbox_threads (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users on delete cascade,
  vendor_id uuid not null references public.vendors on delete cascade,
  buyer_read bigint not null default 0,
  vendor_read bigint not null default 0,
  unique (buyer_id, vendor_id)
);
create index inbox_vendor_threads on public.inbox_threads(vendor_id);
create table public.inbox_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.inbox_threads on delete cascade,
  sender text not null check (sender in ('buyer','vendor')),
  body text not null check (length(trim(body)) between 1 and 4000),
  product jsonb,
  created_at timestamptz not null default now()
);
create index inbox_history on public.inbox_messages(thread_id, id desc);
alter table public.inbox_threads enable row level security;
alter table public.inbox_messages enable row level security;
revoke all on public.inbox_threads, public.inbox_messages from public, anon, authenticated;

-- Called only by the server after getUser(); clients cannot supply an actor or product snapshot.
create function public.message_box(actor uuid, side text, task text, peer uuid default null,
  note text default null, card jsonb default null, cursor_id bigint default null, search_term text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  factory uuid;
  t public.inbox_threads;
  result jsonb;
  recipient text;
begin
  if actor is null or side not in ('buyer','vendor') or side is null then raise exception 'Forbidden' using errcode='42501'; end if;
  if side='vendor' then
    select id into factory from public.vendors where user_id=actor and status='active';
    if factory is null then raise exception 'Forbidden' using errcode='42501'; end if;
  end if;

  if task='contact' and side='buyer' then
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
    select v.id into strict factory from public.vendors v where v.status='active' and
      (case when exists(select 1 from public.vendor_products p where p.shopify_product_gid=card->>'gid')
        then exists(select 1 from public.vendor_products p where p.shopify_product_gid=card->>'gid' and p.vendor_id=v.id)
        else lower(coalesce(nullif(v.shopify_vendor_name,''),v.company_name))=lower(card->>'seller') end);
    if peer is not null and peer<>factory then raise exception 'Product belongs to a different supplier' using errcode='22023'; end if;
    peer:=factory;
    card:=card-'seller'-'gid';
    if task='resolve' then
      return (select jsonb_build_object('id',id,'name',company_name,'product',card) from public.vendors where id=peer);
    end if;
  end if;

  if task='unread' then
    return (select to_jsonb(count(*)) from public.inbox_threads it join public.inbox_messages m on m.thread_id=it.id
      where (side='buyer' and it.buyer_id=actor and m.sender='vendor' and m.id>it.buyer_read)
      or (side='vendor' and it.vendor_id=factory and m.sender='buyer' and m.id>it.vendor_read));
  end if;
  if task='threads' then
    select jsonb_agg(to_jsonb(s) order by s.latest_id desc) into result from (
      select case when side='buyer' then v.id else it.buyer_id end as id,
        case when side='buyer' then v.company_name else 'Buyer '||left(it.buyer_id::text,8) end as name,
        m.body as preview,m.sender,m.id as latest_id,m.created_at,
        (select count(*) from public.inbox_messages u where u.thread_id=it.id and u.sender<>side
          and u.id>case when side='buyer' then it.buyer_read else it.vendor_read end) as unread
      from public.inbox_threads it join public.vendors v on v.id=it.vendor_id
      cross join lateral (select * from public.inbox_messages where thread_id=it.id order by id desc limit 1) m
      where (side='buyer' and it.buyer_id=actor) or (side='vendor' and it.vendor_id=factory)
    ) s;
    return coalesce(result,'[]');
  end if;
  if side='buyer' then
    factory:=peer;
    if not exists(select 1 from public.vendors where id=factory and status='active') then
      raise exception 'Supplier unavailable' using errcode='22023';
    end if;
  end if;
  if task='send' then
    if length(trim(coalesce(note,''))) not between 1 and 4000 then raise exception 'Invalid message' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
    if (select count(*) from public.inbox_messages m join public.inbox_threads it on it.id=m.thread_id
        where m.created_at>now()-interval '1 minute' and m.sender=side
        and ((side='buyer' and it.buyer_id=actor) or (side='vendor' and it.vendor_id=factory)))>=15 then
      raise exception 'Please wait a minute before sending another message' using errcode='P0429';
    end if;
    if side='buyer' then
      insert into public.inbox_threads(buyer_id,vendor_id) values(actor,factory) on conflict do nothing;
    end if;
  end if;
  select * into t from public.inbox_threads where vendor_id=factory and buyer_id=case when side='buyer' then actor else peer end;
  if t.id is null and side='vendor' then raise exception 'Conversation unavailable' using errcode='42501'; end if;
  if task='history' then
    select jsonb_agg(to_jsonb(s) order by id) into result from
      (select id,sender,body,product,created_at from public.inbox_messages where thread_id=t.id
       and (cursor_id is null or id<cursor_id) order by id desc limit 50) s;
    return coalesce(result,'[]');
  elsif task='read' then
    if exists(select 1 from public.inbox_messages where thread_id=t.id and id=cursor_id) then
      update public.inbox_threads set buyer_read=case when side='buyer' then greatest(buyer_read,cursor_id) else buyer_read end,
        vendor_read=case when side='vendor' then greatest(vendor_read,cursor_id) else vendor_read end where id=t.id;
    end if;
    return 'true';
  elsif task='send' then
    -- Serialize opposite-side sends before allocating message IDs and read cursors.
    perform 1 from public.inbox_threads where id=t.id for update;
    insert into public.inbox_messages(thread_id,sender,body,product) values(t.id,side,trim(note),card)
      returning jsonb_build_object('id',id) into result;
    if side='buyer' then select email into recipient from public.vendors where id=factory;
    else select email into recipient from auth.users where id=t.buyer_id; end if;
    return result||jsonb_build_object('recipient',recipient,'contact',case when side='buyer' then t.buyer_id else t.vendor_id end);
  end if;
  raise exception 'Invalid operation' using errcode='22023';
end $$;
revoke all on function public.message_box(uuid,text,text,uuid,text,jsonb,bigint,text) from public,anon,authenticated;
grant execute on function public.message_box(uuid,text,text,uuid,text,jsonb,bigint,text) to service_role;
