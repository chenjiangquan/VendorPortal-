import { getDefaultShopifyLocationId, setInventoryQuantity } from "@/lib/shopify";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

export const maxDuration = 60;
import { inventory } from "@/lib/vendor-inventory";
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
