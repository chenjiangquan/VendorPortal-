-- Run separately after deployment. Requires Cron, pg_net and Vault.
-- Store the same CRON_SECRET as Vercel in Vault as portal_cron_secret.
do $$ begin
 if not exists(select from vault.decrypted_secrets where name='portal_cron_secret' and length(decrypted_secret)>15)
 then raise exception 'Configure portal_cron_secret in Vault first'; end if;
end $$;

select cron.schedule('portal-order-check','*/15 * * * *',$$
 select net.http_get(url:='https://vendors.directsourcehome.com/api/cron/orders',
 headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='portal_cron_secret')),timeout_milliseconds:=60000);
$$);
select cron.schedule('portal-order-retry','* * * * *',$$
 select net.http_get(url:='https://vendors.directsourcehome.com/api/cron/orders?worker=1',
 headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='portal_cron_secret')),timeout_milliseconds:=60000)
 where exists(select from public.order_jobs where due<=now()) or exists(select from public.order_mail where sent_at is null and due<=now());
$$);
