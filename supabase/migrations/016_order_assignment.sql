create table public.order_assignment_log (
  id bigint generated always as identity primary key,
  gid text not null, line_id text not null, previous_vendor uuid, new_vendor uuid not null,
  actor uuid not null, changed_at timestamptz not null default now()
);
alter table public.order_assignment_log enable row level security;
revoke all on order_assignment_log from anon, authenticated;
grant select,insert on order_assignment_log to service_role;
grant usage on sequence order_assignment_log_id_seq to service_role;
create index on public.order_assignment_log(gid);

-- Reuse the normal split/commission calculation, without racing webhook workers.
create function public.admin_apply_order(doc jsonb, snapshot jsonb, actor uuid, change_line text, target uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare
  shop_gid text := doc->>'id';
  rev uuid;
  old_vendor uuid;
  removed uuid;
begin
  perform pg_advisory_xact_lock(hashtext(shop_gid));
  perform 1 from vendor_orders where shopify_order_gid=shop_gid order by id for update;
  if exists(select from (select id,updated_at from vendor_orders where shopify_order_gid=shop_gid) o
      full join jsonb_each_text(snapshot) s on o.id::text=s.key
      where o.updated_at is distinct from s.value::timestamptz)
    or exists(select from vendor_orders where shopify_order_gid=shop_gid and source_updated>(doc->>'updatedAt')::timestamptz)
    then raise exception 'Order changed. Refresh and retry.'; end if;
  insert into order_jobs(gid) values(shop_gid) on conflict do nothing returning revision into rev;
  if rev is null then raise exception 'Order queued. Process pending sync first.'; end if;

  if change_line is not null then
    select i.vendor_id into old_vendor from vendor_order_items i join vendor_orders o on o.id=i.vendor_order_id
      where o.shopify_order_gid=shop_gid and i.shopify_line_item_id=change_line;
    if old_vendor is null and not exists(select from order_exceptions where gid=shop_gid and line_id=change_line and not resolved)
      then raise exception 'Item is no longer available.'; end if;
    if old_vendor=target or not exists(select from vendors where id=target and status='active' for share)
      or not exists(select from jsonb_array_elements(doc->'parts') p, jsonb_array_elements(p->'lines') l
        where p->>'vendor'=target::text and l->>'id'=change_line)
      then raise exception 'Invalid assignment.'; end if;
    if exists(select from vendor_orders o where o.shopify_order_gid=shop_gid and
      (exists(select from payout_lines where order_id=o.id) or o.verified_delivery is not null
       or o.status not in ('open','cancelled') or exists(select from tracking_submissions where vendor_order_id=o.id)))
      then raise exception 'Order locked by settlement, tracking or delivery verification.'; end if;
    insert into order_assignment_log(gid,line_id,previous_vendor,new_vendor,actor)
      values(shop_gid,change_line,old_vendor,target,actor);
    insert into order_exceptions(line_id,gid,assigned,resolved) values(change_line,shop_gid,target,true)
      on conflict(line_id) do update set assigned=target,resolved=true;
  end if;
  perform apply_order(doc || jsonb_build_object('revision',rev));
  if change_line is null then
    -- Backfills must not send historic alerts. Only remove mail inserted by this transaction.
    delete from order_mail where sent_at is null and xmin=pg_current_xact_id()::xid;
  elsif old_vendor is not null and not exists(select from jsonb_array_elements(doc->'parts') p where p->>'vendor'=old_vendor::text) then
    select id into removed from vendor_orders where shopify_order_gid=shop_gid and vendor_id=old_vendor;
    if exists(select from vendor_order_items where vendor_order_id=removed and shopify_line_item_id is distinct from change_line)
      then raise exception 'Other items need review before moving this item.'; end if;
    delete from order_mail where sent_at is null and path='/vendor/orders/'||removed;
    delete from vendor_orders where id=removed;
  end if;
  delete from order_jobs where gid=shop_gid and revision=rev;
end $$;
revoke all on function public.admin_apply_order(jsonb,jsonb,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_apply_order(jsonb,jsonb,uuid,text,uuid) to service_role;
