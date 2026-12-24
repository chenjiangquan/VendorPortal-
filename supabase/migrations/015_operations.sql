-- Jobs are durable. A new event changes revision even while a worker is running.
create table public.order_jobs (
  gid text primary key, revision uuid not null default gen_random_uuid(),
  due timestamptz not null default now(), error text, updated_at timestamptz not null default now()
);
create table public.order_sync_state (
  id int primary key check(id=1), live_from timestamptz not null default now(),
  watermark timestamptz, reconciled timestamptz
);
insert into public.order_sync_state(id) values(1);
create table public.order_exceptions (
  line_id text primary key, gid text not null, order_name text, title text, sku text,
  assigned uuid references public.vendors(id), resolved boolean default false, created_at timestamptz not null default now()
);
create table public.order_mail (
  id uuid primary key default gen_random_uuid(), key text unique not null, vendor_id uuid references public.vendors(id),
  path text not null, subject text not null, body text not null, sent_at timestamptz, due timestamptz default now(), error text
);
create table public.payouts (
  id bigint generated always as identity primary key, vendor_id uuid not null references public.vendors(id),
  currency text not null, amount numeric not null check(amount>0), created_at timestamptz not null default now(),
  created_by uuid not null, paid_at timestamptz, paid_by uuid, reference text unique
);
create table public.payout_lines (
  payout_id bigint references public.payouts(id), order_id uuid references public.vendor_orders(id),
  amount numeric not null, primary key(payout_id,order_id)
);
alter table public.order_jobs enable row level security;
alter table public.order_sync_state enable row level security;
alter table public.order_exceptions enable row level security;
alter table public.order_mail enable row level security;
alter table public.payouts enable row level security;
alter table public.payout_lines enable row level security;
revoke all on order_jobs,order_sync_state,order_exceptions,order_mail,payouts,payout_lines from anon,authenticated;
grant all on order_jobs,order_sync_state,order_exceptions,order_mail,payouts,payout_lines to service_role;
grant usage,select on sequence payouts_id_seq to service_role;
alter table public.vendor_orders
 add column source_updated timestamptz,
 add column delivered_at timestamptz,
 add column verified_delivery timestamptz,
 add column delivery_proof text,
 add column verified_by uuid,
 add column refund_amount numeric default 0,
 add column finance_hold boolean default true;

-- Apply all vendor splits, lines and outgoing notifications in a single transaction.
create function public.apply_order(doc jsonb) returns void language plpgsql set search_path=public as $$
declare
  part jsonb; old vendor_orders; current_row vendor_orders; net numeric; rate numeric;
  version_at timestamptz := (doc->>'updatedAt')::timestamptz;
  live boolean; kind text; fee numeric; problem jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(doc->>'id'));
  if not exists(select from order_jobs where gid=doc->>'id' and revision=(doc->>'revision')::uuid for update) then return; end if;
  if exists(select from vendor_orders where shopify_order_gid=doc->>'id' and source_updated>version_at) then return; end if;
  select (doc->>'createdAt')::timestamptz >= live_from into live from order_sync_state where id=1;
  update order_exceptions set resolved=true where gid=doc->>'id';
  for problem in select * from jsonb_array_elements(doc->'unmatched') loop
    insert into order_exceptions(line_id,gid,order_name,title,sku) values(problem->>'id',doc->>'id',doc->>'name',problem->>'title',problem->>'sku')
    on conflict(line_id) do update set resolved=false;
    if live then
      insert into order_mail(key,path,subject,body) values('unmatched:'||(doc->>'id'),'/admin/orders','Unmatched order '||(doc->>'name'),'Assign the unmatched items before fulfilment.') on conflict do nothing;
    end if;
  end loop;
  for part in select * from jsonb_array_elements(doc->'parts') loop
    select * into old from vendor_orders where shopify_order_id=doc->>'legacyResourceId' and vendor_id=(part->>'vendor')::uuid for update;
    net := (part->>'net')::numeric;
    rate := coalesce(old.commission_rate,(part->>'rate')::numeric,0);
    fee := round(net*rate/100,(doc->>'digits')::int);
    insert into vendor_orders(vendor_id,shopify_order_id,shopify_order_gid,shopify_order_name,customer_name,customer_email,
      shipping_address,billing_address,total_price,vendor_subtotal,commission_rate,commission_amount,payout_amount,
      currency,financial_status,fulfillment_status,ordered_at,status,source_updated,delivered_at,refund_amount,finance_hold)
    values((part->>'vendor')::uuid,doc->>'legacyResourceId',doc->>'id',doc->>'name',doc->'customer'->>'displayName',doc->'customer'->>'email',
      doc->'shippingAddress','{}',net,net,rate,fee,net-fee,doc->>'currency',doc->>'displayFinancialStatus',doc->>'displayFulfillmentStatus',
      (doc->>'createdAt')::timestamptz,case when doc->>'cancelledAt' is not null then 'cancelled' else coalesce(old.status,'open') end,
      version_at,(part->>'delivery')::timestamptz,(part->>'refund')::numeric,(doc->>'hold')::boolean)
    on conflict(shopify_order_id,vendor_id) do update set
      shopify_order_gid=excluded.shopify_order_gid,shipping_address=excluded.shipping_address,
      total_price=net,vendor_subtotal=net,commission_amount=fee,payout_amount=net-fee,
      financial_status=excluded.financial_status,fulfillment_status=excluded.fulfillment_status,
      status=excluded.status,source_updated=version_at,delivered_at=excluded.delivered_at,
      finance_hold=excluded.finance_hold,refund_amount=excluded.refund_amount
    returning * into current_row;
    delete from vendor_order_items where vendor_order_id=current_row.id;
    insert into vendor_order_items(vendor_order_id,vendor_id,shopify_line_item_id,shopify_product_gid,shopify_variant_gid,title,sku,quantity,price,total)
      select current_row.id,current_row.vendor_id,x.id,x.product,x.variant,x.title,x.sku,x.qty,x.price,x.total
      from jsonb_to_recordset(part->'lines') x(id text,product text,variant text,title text,sku text,qty integer,price numeric,total numeric);
    kind := case when current_row.status='cancelled' and old.status is distinct from 'cancelled' then 'Cancelled'
      when old.id is null and live then 'New'
      when old.source_updated is not null and current_row.refund_amount>old.refund_amount then 'Refund'
      when old.source_updated is not null and old.financial_status is distinct from 'PAID' and current_row.financial_status='PAID' then 'Paid' end;
    if kind is not null and (live or old.source_updated is not null) then
      insert into order_mail(key,vendor_id,path,subject,body)
      values(kind||':'||current_row.id||case when kind='Refund' then ':'||current_row.refund_amount else '' end,current_row.vendor_id,
        '/vendor/orders/'||current_row.id,kind||' order '||current_row.shopify_order_name,
        'Payment: '||coalesce(current_row.financial_status,'PENDING')||' · '||current_row.currency||' '||net||
        case when current_row.status='cancelled' then '. Do not ship.' when current_row.financial_status='PAID' then '. Review the order before dispatch.' else '. Do not ship until payment is confirmed.' end)
      on conflict do nothing;
    end if;
  end loop;
  update vendor_orders v set finance_hold=true where shopify_order_gid=doc->>'id' and not exists
    (select from jsonb_array_elements(doc->'parts') x where x->>'vendor'=v.vendor_id::text);
end $$;

create view public.settlement_rows with (security_invoker=true) as
select v.*, coalesce(v.delivered_at,v.verified_delivery)+interval '336 hours' as eligible_at,
 coalesce(l.paid,0) paid, coalesce(l.processing,0) processing,
 (case when v.status='cancelled' or v.financial_status='REFUNDED' then 0 else v.payout_amount end)-coalesce(l.paid,0)-coalesce(l.processing,0) balance,
 coalesce(not v.finance_hold and v.source_updated is not null and
 (v.status='cancelled' or v.financial_status='REFUNDED' or (v.financial_status in ('PAID','PARTIALLY_REFUNDED')
 and coalesce(v.delivered_at,v.verified_delivery)<=now()-interval '336 hours')),false)
 and not exists(select from order_jobs where gid=v.shopify_order_gid) as eligible
from vendor_orders v left join lateral (
 select sum(a.amount) filter(where b.paid_at is not null) paid,sum(a.amount) filter(where b.paid_at is null) processing
 from payout_lines a join payouts b on a.payout_id=b.id where a.order_id=v.id
) l on true;
revoke all on settlement_rows from anon,authenticated;
grant select on settlement_rows to service_role;
create function public.create_payout(factory uuid, money_code text, actor uuid, expected numeric) returns bigint language plpgsql set search_path=public as $$
declare total numeric; batch bigint;
begin
 perform pg_advisory_xact_lock(hashtext(factory::text));
 perform 1 from vendor_orders where vendor_id=factory and currency=money_code order by id for update;
 if exists(select from payouts where vendor_id=factory and currency=money_code and paid_at is null) then raise exception 'Finish the open payout first'; end if;
 if exists(select from settlement_rows where vendor_id=factory and currency=money_code and not eligible and paid>0 and (balance<0 or finance_hold))
 then raise exception 'Review outstanding adjustments first'; end if;
 select sum(balance) into total from settlement_rows where vendor_id=factory and currency=money_code and eligible;
 if total is null or total<=0 or total<>expected then raise exception 'Balance changed or not yet eligible'; end if;
 insert into payouts(vendor_id,currency,created_by,amount) values(factory,money_code,actor,total) returning id into batch;
 insert into payout_lines select batch,id,balance from settlement_rows where vendor_id=factory and currency=money_code and eligible and balance<>0;
 if (select coalesce(sum(amount),0) from payout_lines where payout_id=batch)<>total then raise exception 'Refresh and retry'; end if;
 return batch;
end $$;
revoke execute on function apply_order(jsonb),create_payout(uuid,text,uuid,numeric) from public,anon,authenticated;
grant execute on function apply_order(jsonb),create_payout(uuid,text,uuid,numeric) to service_role;
create function public.finish_payout(batch bigint, actor uuid, receipt text) returns void language plpgsql set search_path=public as $$
declare b payouts;
begin
 select * into strict b from payouts where id=batch and paid_at is null for update;
 if receipt is null then
   delete from payout_lines where payout_id=batch;
   delete from payouts where id=batch;
   return;
 end if;
 perform 1 from vendor_orders where vendor_id=b.vendor_id and currency=b.currency order by id for update;
 if exists(select from settlement_rows s join payout_lines l on l.order_id=s.id where l.payout_id=batch and (not s.eligible or s.balance<>0))
 then raise exception 'Payout changed'; end if;
 if exists(select from settlement_rows where vendor_id=b.vendor_id and currency=b.currency and paid>0 and (balance<0 or finance_hold))
 then raise exception 'Review outstanding adjustments first'; end if;
 update payouts set reference=receipt,paid_at=now(),paid_by=actor where id=batch;
 insert into order_mail(key,vendor_id,path,subject,body) values('paid:'||batch,b.vendor_id,'/vendor/finance','Payout DSH-'||batch,'Payment recorded: '||b.currency||' '||b.amount);
end $$;
revoke execute on function finish_payout(bigint,uuid,text) from public,anon,authenticated;
grant execute on function finish_payout(bigint,uuid,text) to service_role;
-- One import group is atomic. Serialize SKU checks across simultaneous imports.
create function public.import_draft(factory uuid, doc jsonb) returns uuid language plpgsql set search_path=public as $$
declare pid uuid; skus text[];
begin
 perform pg_advisory_xact_lock(hashtext(factory::text));
 select array_agg(lower(trim(x->>'sku'))) into skus from jsonb_array_elements(
   case when (doc->>'has_variants')::boolean then doc->'variants' else jsonb_build_array(doc) end) x;
 if exists(select from vendor_products where vendor_id=factory and lower(trim(sku))=any(skus))
   or exists(select from product_variants where vendor_id=factory and lower(trim(sku))=any(skus))
   or cardinality(skus)<>(select count(distinct x) from unnest(skus) x)
 then raise exception 'Duplicate SKU'; end if;
 insert into vendor_products(vendor_id,title,product_type,category,description_data,weight,material,colour,price,compare_at_price,stock,sku,has_variants,options,status,tags)
 values(factory,doc->>'title',doc->>'product_type',doc->>'category',doc->'description_data',doc->>'weight',doc->>'material',doc->>'colour',
 (doc->>'price')::numeric,(doc->>'compare_at_price')::numeric,(doc->>'stock')::int,doc->>'sku',(doc->>'has_variants')::boolean,doc->'options','draft','{}') returning id into pid;
 insert into product_variants(product_id,vendor_id,sku,price,compare_at_price,stock,option1_name,option1_value,option2_name,option2_value)
 select pid,factory,x.sku,x.price,x.compare_at_price,x.stock,x.option1_name,x.option1_value,x.option2_name,x.option2_value
 from jsonb_to_recordset(doc->'variants') x(sku text,price numeric,compare_at_price numeric,stock int,option1_name text,option1_value text,option2_name text,option2_value text);
 insert into product_images(product_id,vendor_id,url,storage_path,position)
 select pid,factory,x.url,nullif(x.storage_path,''),x.position from jsonb_to_recordset(doc->'pending_images') x(url text,storage_path text,position int);
 return pid;
end $$;
revoke execute on function import_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function import_draft(uuid,jsonb) to service_role;
