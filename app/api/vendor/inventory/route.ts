import { getDefaultShopifyLocationId, setInventoryQuantity, shopifyGraphQL } from "@/lib/shopify";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

export const maxDuration = 60;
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
async function inventory(vendor: string, location: string, only?: string[]) {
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
export async function GET() {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const location = await getDefaultShopifyLocationId();
  const rows = await inventory(ctx.vendor.id, location.locationId);
  const { data: history } = await createAdminClient()
    .from("activity_logs")
    .select("created_at,metadata")
    .eq("vendor_id", ctx.vendor.id)
    .eq("action", "stock_changed")
    .order("created_at", { ascending: false })
    .limit(30);
  return Response.json({ rows, history, location }, { headers: { "Cache-Control": "private, no-store" } });
}
const schema = z.object({
  location: z.string(),
  changes: z
    .array(
      z.object({
        id: z.uuid(),
        productId: z.uuid(),
        item: z.string(),
        before: z.number().int(),
        stock: z.number().int().min(0).max(2147483647),
      }),
    )
    .min(1)
    .max(10),
});
export async function POST(req: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return new Response(null, { status: 400 });
  const { location, changes } = parsed.data;
  if (location !== (await getDefaultShopifyLocationId()).locationId) return new Response(null, { status: 409 });
  const db = createAdminClient();
  const rows = await inventory(
    ctx.vendor.id,
    location,
    changes.map((x) => x.productId),
  );
  const failed: string[] = [];
  for (const change of changes) {
    const row = rows.find((r) => r.id === change.id && r.productId === change.productId && r.item === change.item);
    if (!row || row.stock !== change.before) {
      failed.push(change.id);
      continue;
    }
    try {
      await setInventoryQuantity(row.item, location, change.stock, row.productId, change.before);
      await db
        .from("activity_logs")
        .insert({
          user_id: ctx.user.id,
          vendor_id: ctx.vendor.id,
          action: "stock_changed",
          entity_type: "vendor_products",
          entity_id: row.productId,
          metadata: { sku: row.sku, title: row.title, location, ...change },
        })
        .throwOnError();
      await db
        .from(row.multi ? "product_variants" : "vendor_products")
        .update({ stock: change.stock })
        .eq("vendor_id", ctx.vendor.id)
        .eq("id", row.id)
        .eq("shopify_inventory_item_gid", row.item)
        .throwOnError();
    } catch {
      failed.push(change.id);
    }
  }
  return Response.json({ failed });
}
