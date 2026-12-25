create table public.portal_announcements (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references public.vendors(id) on delete cascade,
  title text not null, body text not null, author uuid not null references auth.users(id),
  created_at timestamptz not null default now(), withdrawn_at timestamptz
);
create table public.vendor_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  email text not null, permissions text[] not null check (
    cardinality(permissions)>0 and permissions <@ array['products','orders','sales']::text[]
  ),
  active boolean not null default true, created_at timestamptz not null default now()
);
alter table public.portal_announcements enable row level security;
alter table public.vendor_staff enable row level security;
revoke all on public.portal_announcements, public.vendor_staff from anon, authenticated;
grant select,insert,update on public.portal_announcements, public.vendor_staff to service_role;

-- The server copies each owned image to an independent object before attaching it.
create function public.duplicate_product(factory uuid, source_id uuid, new_title text,
  keep_stock boolean, photos jsonb)
returns uuid language plpgsql set search_path=public as $$
declare pid uuid;
begin
  insert into vendor_products(vendor_id,title,description,description_data,product_type,
    category,category_id,shopify_category_id,tags,price,compare_at_price,cost_price,stock,
    material,colour,dimensions,weight,lead_time,shipping_note,care_instruction,
    google_product_category,has_variants,options,status)
  select factory,new_title,description,description_data,product_type,category,category_id,
    shopify_category_id,tags,price,compare_at_price,cost_price,case when keep_stock then stock else 0 end,
    material,colour,dimensions,weight,lead_time,shipping_note,care_instruction,
    google_product_category,has_variants,options,'draft'
  from vendor_products where vendor_id=factory and id=source_id returning id into pid;
  if pid is null then raise exception 'Product unavailable'; end if;

  insert into product_variants(product_id,vendor_id,option1_name,option1_value,option2_name,
    option2_value,option3_name,option3_value,price,compare_at_price,stock)
  select pid,factory,option1_name,option1_value,option2_name,option2_value,option3_name,
    option3_value,price,compare_at_price,case when keep_stock then stock else 0 end
    from product_variants where product_id=source_id and vendor_id=factory;
  insert into product_images(product_id,vendor_id,url,storage_path,alt_text,position)
    select pid,factory,x.url,x.storage_path,x.alt_text,x.position
    from jsonb_to_recordset(photos) x(url text,storage_path text,alt_text text,position int);
  return pid;
end $$;

create function public.vendor_sales(factory uuid, days integer)
returns jsonb language sql stable set search_path=public as $$
  with sales as (
    select id, currency, (ordered_at at time zone 'Europe/London')::date as day,
           vendor_subtotal as amount
    from vendor_orders where vendor_id=factory and status<>'cancelled'
      and financial_status in ('PAID','PARTIALLY_REFUNDED')
  ), periods as (
    select (now() at time zone 'Europe/London')::date as today
  ), totals as (
    select currency, sum(amount) as lifetime,
      coalesce(sum(amount) filter(where day=today),0) as today_sales,
      coalesce(sum(amount) filter(where day>=date_trunc('month',today)),0) as month_sales
    from sales cross join periods group by currency
  ), recent as (
    select * from sales cross join periods where day between today-days+1 and today
  ), daily as (
    select currency,day,sum(amount) as value,count(*) as orders from recent group by currency,day
  ), ranking as (
    select r.currency, max(i.title) as title, sum(i.quantity) as units,sum(i.total) as value
    from recent r join vendor_order_items i on i.vendor_order_id=r.id and i.vendor_id=factory
    where i.quantity>0 group by r.currency,coalesce(i.shopify_product_gid,i.title)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'currency',t.currency,'today',t.today_sales,'month',t.month_sales,'lifetime',t.lifetime,
    'available',(select coalesce(sum(balance),0) from settlement_rows s where s.vendor_id=factory and s.currency=t.currency and s.eligible),
    'daily',(select jsonb_agg(d order by day) from daily d where d.currency=t.currency),
    'top',(select jsonb_agg(p) from (select * from ranking where currency=t.currency order by value desc,title limit 5) p)
  ) order by t.currency),'[]'::jsonb) from totals t;
$$;
revoke execute on function public.duplicate_product(uuid,uuid,text,boolean,jsonb), public.vendor_sales(uuid,integer) from public,anon,authenticated;
grant execute on function public.duplicate_product(uuid,uuid,text,boolean,jsonb), public.vendor_sales(uuid,integer) to service_role;
