begin;
create table public.delivery_templates(
 id uuid primary key default gen_random_uuid(),
 vendor_id uuid not null references public.vendors on delete cascade,
 name text not null, rates jsonb not null, revision uuid not null default gen_random_uuid(),
 unique(vendor_id,name)
);
alter table public.vendor_products add column vendor_paused boolean not null default false;
create table public.product_jobs(
 id uuid primary key default gen_random_uuid(), batch uuid not null default gen_random_uuid(),
 vendor_id uuid not null references public.vendors on delete cascade,
 product_id uuid not null references public.vendor_products on delete cascade,
 kind text not null, payload jsonb not null default '{}',
 state text not null default 'queued', attempts int not null default 0,
 due timestamptz not null default now(), created_at timestamptz not null default now(),
 detail text, notified boolean not null default false
);
create unique index product_job_lock on public.product_jobs(product_id) where state in ('queued','running');
create index product_job_due on public.product_jobs(state,due);
create index product_job_history on public.product_jobs(product_id,created_at desc);
create table public.product_worker(key text primary key default gen_random_uuid()::text);
insert into public.product_worker default values;
alter table public.product_worker enable row level security;
alter table public.product_jobs enable row level security;
alter table public.delivery_templates enable row level security;
revoke all on public.product_worker,public.product_jobs,public.delivery_templates from public,anon,authenticated;
grant select on public.product_worker to service_role;
grant select,insert,update,delete on public.product_jobs,public.delivery_templates to service_role;

-- Template version and the confirmed product set are committed together.
create function public.queue_products(factory uuid,jobs jsonb,edit jsonb default null)
returns void language plpgsql set search_path=public as $$
begin
 if edit is not null then
  update delivery_templates set rates=edit->'rates',name=edit->>'name',revision=(edit->>'next')::uuid
  where id=(edit->>'id')::uuid and vendor_id=factory and revision=(edit->>'revision')::uuid;
  if not found then raise exception 'Template changed'; end if;
 end if;
 insert into product_jobs(vendor_id,product_id,batch,kind,payload)
 select factory,p.id,j.batch,j.kind,j.payload from jsonb_to_recordset(jobs)
 as j(id uuid,batch uuid,kind text,payload jsonb)
 join vendor_products p on p.id=j.id and p.vendor_id=factory and p.status='shopify_draft'
 and p.updated_at=(j.payload->>'version')::timestamptz;
 if (select count(*) from product_jobs where batch=(jobs->0->>'batch')::uuid) <> jsonb_array_length(jobs)
 then raise exception 'Selection changed'; end if;
end $$;

create function public.finish_product_job(job uuid,attempt int,patch jsonb,lines jsonb)
returns void language plpgsql set search_path=public as $$
declare j product_jobs; v jsonb;
begin
 select * into strict j from product_jobs where id=job and state='running' and attempts=attempt for update;
 if j.kind <> 'audit' then
  update vendor_products set market_pricing=coalesce(patch->'markets',market_pricing),
   vendor_paused=coalesce((patch->>'paused')::boolean,vendor_paused),
   shopify_status=coalesce(patch->>'status',shopify_status),
   price=coalesce((patch->>'price')::numeric,price),
   compare_at_price=case when patch?'compare' then (patch->>'compare')::numeric else compare_at_price end,
   stock=coalesce((patch->>'stock')::int,stock)
  where id=j.product_id and vendor_id=j.vendor_id and status='shopify_draft'
   and updated_at=(j.payload->>'version')::timestamptz;
  if not found then raise exception 'Product changed'; end if;
  for v in select value from jsonb_array_elements(lines) loop
   update product_variants set stock=coalesce((v->>'stock')::int,stock),
    price=coalesce((v->>'price')::numeric,price),
    compare_at_price=case when v?'compare' then (v->>'compare')::numeric else compare_at_price end
   where product_id=j.product_id and vendor_id=j.vendor_id and id=(v->>'id')::uuid;
   if not found then raise exception 'Variant changed'; end if;
  end loop;
 end if;
 update product_jobs set state='done',detail=null,payload='{}' where id=job;
end $$;
revoke execute on function public.queue_products(uuid,jsonb,jsonb),public.finish_product_job(uuid,int,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.queue_products(uuid,jsonb,jsonb),public.finish_product_job(uuid,int,jsonb,jsonb) to service_role;
commit;
