begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('portal-product-check','35 2 * * *',$task$
 insert into public.product_jobs(vendor_id,product_id,kind)
 select vendor_id,id,'audit' from public.vendor_products p
 where status='shopify_draft' and shopify_product_gid is not null
 and exists(select from public.vendors v where v.id=p.vendor_id and v.status='active')
 and not exists(select from public.product_change_requests where product_id=p.id and status='pending')
 and not exists(select from public.product_jobs where product_id=p.id and state='failed'
 and created_at=(select max(created_at) from public.product_jobs where product_id=p.id))
 on conflict do nothing;
 delete from public.product_jobs where kind='audit' and state='done' and created_at<now()-interval '7 days';
$task$);
select cron.schedule('portal-product-worker','* * * * *',$task$
 select net.http_post(url:='https://vendors.directsourcehome.com/api/cron/products',
 headers:=jsonb_build_object('Authorization','Bearer '||(select key from public.product_worker)),timeout_milliseconds:=60000)
 where exists(select from public.product_jobs where state in ('queued','running') and due<=now() or state='failed' and not notified);
$task$);
commit;
