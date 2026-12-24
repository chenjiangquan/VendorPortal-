-- Aggregate in Postgres (not just the first page returned by PostgREST).
-- The invoker's existing vendor_orders policies still apply.
create view public.vendor_finance with (security_invoker = true) as
select vendor_id, currency,
  count(*) filter (where paid) as orders,
  coalesce(sum(vendor_subtotal) filter (where paid), 0) as gross,
  coalesce(sum(commission_amount) filter (where paid), 0) as commission,
  coalesce(sum(payout_amount) filter (where paid), 0) as estimated,
  count(*) filter (where upper(financial_status) = 'PARTIALLY_REFUNDED') as partial_refunds
from (
  select *, upper(financial_status) = 'PAID' as paid
  from public.vendor_orders where status <> 'cancelled'
) o
group by vendor_id, currency;
revoke all on public.vendor_finance from public, anon;
grant select on public.vendor_finance to authenticated;

-- Vendor-to-platform conversations never share buyer threads or buyer credentials.
create table public.vendor_support_threads (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  admin_id uuid not null references public.profiles(id) on delete cascade,
  vendor_read bigint not null default 0,
  admin_read bigint not null default 0,
  unique (vendor_id, admin_id)
);
create table public.vendor_support_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.vendor_support_threads(id) on delete cascade,
  sender text not null check (sender in ('vendor', 'admin')),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index vendor_support_history on public.vendor_support_messages(thread_id,id);
alter table public.vendor_support_threads enable row level security;
alter table public.vendor_support_messages enable row level security;
revoke all on public.vendor_support_threads, public.vendor_support_messages from public, anon, authenticated;

create function public.vendor_support_box(actor uuid, side text, task text, peer uuid default null,
  note text default null, cursor_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account uuid;
  factory uuid;
  thread public.vendor_support_threads;
  result jsonb;
  notify boolean := false;
begin
  select p.id into account from public.app_settings s join public.profiles p
    on s.value = to_jsonb(p.id::text) and p.role='admin'
    where s.key='message_support_admin_id';
  if account is null or actor is null then raise insufficient_privilege; end if;
  if side='vendor' and peer is null then
    select v.id into strict factory from public.vendors v
      join public.profiles p on p.id=v.user_id and p.role='vendor'
      where v.user_id=actor and v.status='active';
  elsif side='admin' and actor=account then
    if task='threads' then
      select jsonb_agg(to_jsonb(s) order by s.created_at desc) into result from (
        select t.id, v.company_name as name, true as support, m.body as preview, m.sender, m.created_at,
          (select count(*) from public.vendor_support_messages u
           where u.thread_id=t.id and u.sender='vendor' and u.id>t.admin_read) as unread
        from public.vendor_support_threads t join public.vendors v on v.id=t.vendor_id and v.status='active'
        cross join lateral (select * from public.vendor_support_messages where thread_id=t.id order by id desc limit 1) m
        where t.admin_id=actor
      ) s;
      return coalesce(result,'[]');
    end if;
  else raise insufficient_privilege;
  end if;

  if task='unread' then
    return (select to_jsonb(count(*)) from public.vendor_support_threads t
      join public.vendor_support_messages m on m.thread_id=t.id
      join public.vendors v on v.id=t.vendor_id and v.status='active'
      where t.admin_id=account and m.sender<>side and
        ((side='vendor' and t.vendor_id=factory and m.id>t.vendor_read)
         or (side='admin' and m.id>t.admin_read)));
  end if;
  if task='send' and side='vendor' then
    insert into public.vendor_support_threads(vendor_id,admin_id) values(factory,account) on conflict do nothing;
  end if;
  select t.* into thread from public.vendor_support_threads t
    join public.vendors v on v.id=t.vendor_id and v.status='active'
    where t.admin_id=account and ((side='vendor' and t.vendor_id=factory) or (side='admin' and t.id=peer));
  if thread.id is null then
    if task='history' and side='vendor' then return '[]'; end if;
    raise insufficient_privilege;
  end if;
  if task='history' then
    select jsonb_agg(to_jsonb(s) order by s.id) into result from (
      select id,sender,body,created_at from public.vendor_support_messages
      where thread_id=thread.id and (cursor_id is null or id<cursor_id)
      order by id desc limit 50
    ) s;
    return coalesce(result,'[]');
  elsif task='read' then
    update public.vendor_support_threads set
      vendor_read=case when side='vendor' then greatest(vendor_read,cursor_id) else vendor_read end,
      admin_read=case when side='admin' then greatest(admin_read,cursor_id) else admin_read end
    where id=thread.id and exists (select 1 from public.vendor_support_messages where thread_id=thread.id and id=cursor_id);
    return 'true';
  elsif task='send' then
    if length(trim(coalesce(note,''))) not between 1 and 4000 then raise invalid_parameter_value; end if;
    -- Lock before checking unread state so a burst of messages triggers one email.
    select * into strict thread from public.vendor_support_threads where id=thread.id for update;
    if (select count(*) from public.vendor_support_messages where thread_id=thread.id
        and sender=side and created_at>now()-interval '1 minute') >= 15 then
      raise exception 'Slow down' using errcode='P0429';
    end if;
    notify := side='vendor' and not exists (select 1 from public.vendor_support_messages
      where thread_id=thread.id and sender='vendor' and id>thread.admin_read);
    insert into public.vendor_support_messages(thread_id,sender,body) values(thread.id,side,trim(note))
      returning jsonb_build_object('id',id,'contact',thread.id) into result;
    if notify then
      return result || jsonb_build_object('recipient',(select email from auth.users where id=account));
    end if;
    return result;
  end if;
  raise invalid_parameter_value;
end $$;
revoke all on function public.vendor_support_box(uuid,text,text,uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.vendor_support_box(uuid,text,text,uuid,text,bigint) to service_role;
