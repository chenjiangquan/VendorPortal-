import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { availableCountries, type Pricing } from "@/lib/market-pricing";

export async function GET(req: Request) {
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const target = new URL(req.url).searchParams.get("target");
  if (target && !availableCountries.includes(target)) return new Response(null, { status: 400 });
  const counts: Record<string, number> = {};
  const products = [];
  let total = 0,
    legacy = 0;
  const db = createAdminClient();
  for (let offset = 0; ; offset += 200) {
    const { data } = await db
      .from("vendor_products")
      .select(
        "id,title,updated_at,market_pricing,vendor_paused,has_variants,sku,stock,price,compare_at_price,product_variants(id,option1_value,option2_value,option3_value,sku,stock,price,compare_at_price),product_change_requests(status)",
      )
      .eq("vendor_id", ctx.vendor.id)
      .eq("status", "shopify_draft")
      .eq("vendor_paused", false)
      .not("shopify_product_gid", "is", null)
      .order("id")
      .range(offset, offset + 199)
      .throwOnError();
    for (const p of data) {
      if (p.product_change_requests.some((r) => r.status === "pending")) continue;
      const markets = p.market_pricing as Pricing | null;
      if (!markets || !Object.keys(markets).length) {
        legacy++;
        continue;
      }
      total++;
      for (const code of Object.keys(markets)) counts[code] = (counts[code] ?? 0) + 1;
      if (!target || markets[target]) continue;
      products.push(p);
    }
    if (data.length < 200) break;
  }
  return Response.json({ counts, total, legacy, products });
}
