-- Stable links survive edits; revision remains the single-use token for promotion.
alter table public.product_autosaves
  add column id uuid not null default gen_random_uuid(),
  add column created_at timestamptz not null default now(),
  drop constraint product_autosaves_pkey,
  add primary key (id),
  add unique (vendor_id, revision);
