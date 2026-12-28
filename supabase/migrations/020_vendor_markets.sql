-- Null marks legacy products. Do not backfill prices or shipping.
alter table public.vendor_products add column market_pricing jsonb;
create table public.vendor_markets (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object')
);
alter table public.vendor_markets enable row level security;
revoke all on public.vendor_markets from public, anon, authenticated;
grant select,insert,update on public.vendor_markets to service_role;

-- Keep the 018 atomic draft/variant/photo transaction and single-use revision.
create function public.create_market_draft(factory uuid, actor uuid, draft jsonb, variants jsonb, photos jsonb, revision_id uuid default null)
returns jsonb language plpgsql set search_path=public as $$
declare saved jsonb;
begin
  saved := create_vendor_draft(factory, actor, draft, variants, photos, revision_id);
  update vendor_products set market_pricing = draft->'market_pricing'
  where id=(saved->>'id')::uuid and vendor_id=factory;
  return saved || jsonb_build_object('market_pricing',draft->'market_pricing');
end $$;
revoke execute on function public.create_market_draft(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.create_market_draft(uuid,uuid,jsonb,jsonb,jsonb,uuid) to service_role;

create function public.import_market_draft(factory uuid, doc jsonb)
returns uuid language plpgsql set search_path=public as $$
declare pid uuid;
begin
  pid := import_draft(factory, doc);
  update vendor_products set market_pricing = doc->'market_pricing'
  where id=pid and vendor_id=factory;
  return pid;
end $$;
revoke execute on function public.import_market_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.import_market_draft(uuid,jsonb) to service_role;
