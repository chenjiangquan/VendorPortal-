create table public.product_autosaves (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  revision uuid not null,
  snapshot jsonb not null
);
alter table public.product_autosaves enable row level security;
revoke all on public.product_autosaves from public,anon,authenticated;
grant select,insert,update,delete on public.product_autosaves to service_role;

-- A failed image or variant insert must not leave a partial product.
create function public.create_vendor_draft(factory uuid, actor uuid, draft jsonb, variants jsonb, photos jsonb, revision_id uuid default null)
returns jsonb language plpgsql set search_path=public as $$
declare
  saved vendor_products;
begin
  if revision_id is not null then
    delete from product_autosaves where vendor_id=factory and revision=revision_id;
    if not found then raise exception 'Draft changed. Reload before saving.'; end if;
  end if;
  insert into vendor_products(vendor_id, status, title, description, description_data, product_type,
    category, category_id, shopify_category_id, tags, price, compare_at_price, cost_price, sku, barcode,
    stock, material, colour, dimensions, weight, lead_time, shipping_note, care_instruction, seo_title,
    seo_description, google_product_category, has_variants, options)
  select factory, 'draft', title, description, description_data, product_type,
    category, category_id, shopify_category_id, tags, price, compare_at_price, cost_price, sku, barcode,
    stock, material, colour, dimensions, weight, lead_time, shipping_note, care_instruction, seo_title,
    seo_description, google_product_category, has_variants, options
  from jsonb_populate_record(null::vendor_products, '{"stock":0,"has_variants":false}'::jsonb || draft)
  returning * into saved;

  insert into product_variants(product_id, vendor_id, option1_name, option1_value, option2_name,
    option2_value, option3_name, option3_value, sku, barcode, price, compare_at_price, stock)
  select saved.id, factory, option1_name, option1_value, option2_name, option2_value, option3_name,
    option3_value, sku, barcode, price, compare_at_price, stock
  from jsonb_populate_recordset(null::product_variants, variants);

  insert into product_images(product_id, vendor_id, url, storage_path, alt_text, position)
  select saved.id, factory, photo->>'url', photo->>'storage_path', coalesce(photo->>'alt_text',''),
    coalesce((photo->>'position')::int, ordinal::int-1)
  from jsonb_array_elements(photos) with ordinality as items(photo, ordinal);

  insert into activity_logs(user_id,vendor_id,action,entity_type,entity_id)
    values(actor,factory,'product_draft_saved','vendor_products',saved.id);
  return to_jsonb(saved);
end $$;
revoke execute on function public.create_vendor_draft(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.create_vendor_draft(uuid,uuid,jsonb,jsonb,jsonb,uuid) to service_role;
