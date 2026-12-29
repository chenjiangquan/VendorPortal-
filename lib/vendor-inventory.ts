import { shopifyGraphQL } from "@/lib/shopify";
import { createAdminClient } from "@/lib/supabase/admin";
const query = `query Inventory($ids:[ID!]!,$location:ID!){
 nodes(ids:$ids){ ... on InventoryItem {
   id tracked
   variants(first:2){nodes{ id product { id metafield(namespace:"vendor_portal",key:"vendor_id"){value} } }}
   inventoryLevel(locationId:$location){quantities(names:["available"]){quantity}}
 }}
}`;
type Stock = {
  id: string;
  tracked: boolean;
  variants: { nodes: { id: string; product: { id: string; metafield?: { value: string } } }[] };
  inventoryLevel?: { quantities: { quantity: number }[] };
};
type Row = {
  id: string;
  productId: string;
  product: string;
  item: string;
  variant: string;
  title: string;
  sku: string;
  multi: boolean;
  stock: number | null;
};
export async function inventory(vendor: string, location: string, only?: string[]) {
  const db = createAdminClient();
  const rows: Row[] = [];
  for (let start = 0; ; start += 250) {
    let q = db
      .from("vendor_products")
      .select(
        "id,title,sku,shopify_product_gid,shopify_variant_gid,shopify_inventory_item_gid,has_variants,product_variants(id,sku,option1_value,option2_value,option3_value,shopify_variant_gid,shopify_inventory_item_gid)",
      )
      .eq("vendor_id", vendor)
      .eq("status", "shopify_draft")
      .order("id")
      .range(start, start + 249);
    if (only) q = q.in("id", only);
    const { data } = await q.throwOnError();
    for (const p of data)
      for (const x of p.has_variants ? p.product_variants : [p]) {
        const suffix =
          "option1_value" in x
            ? [x.option1_value, x.option2_value, x.option3_value].filter(Boolean).join(" / ")
            : "";
        rows.push({
          id: x.id,
          productId: p.id,
          product: p.shopify_product_gid,
          item: x.shopify_inventory_item_gid,
          variant: x.shopify_variant_gid,
          title: [p.title, suffix].filter(Boolean).join(" · "),
          sku: x.sku || "",
          multi: p.has_variants,
          stock: null,
        });
      }
    if (data.length < 250) break;
  }
  const ids = [
    ...new Set(rows.map((r) => r.item).filter((id) => /^gid:\/\/shopify\/InventoryItem\/\d+$/.test(id))),
  ];
  for (let offset = 0; offset < ids.length; offset += 40) {
    const { nodes } = await shopifyGraphQL<{ nodes: (Stock | null)[] }>(query, {
      ids: ids.slice(offset, offset + 40),
      location,
    });
    for (const node of nodes) {
      if (!node?.tracked || node.variants?.nodes.length !== 1) continue;
      const [variant] = node.variants.nodes;
      if (variant.product.metafield?.value !== vendor) continue;
      const matches = rows.filter(
        (r) => r.item === node.id && r.product === variant.product.id && r.variant === variant.id,
      );
      if (matches.length === 1) matches[0].stock = node.inventoryLevel?.quantities[0]?.quantity ?? null;
    }
  }
  return rows;
}
