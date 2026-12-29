import { marketSettings } from "@/lib/vendor-markets";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { availableCountries, configurableCountries, settingsSchema } from "@/lib/market-pricing";
import { updateMarketAccess } from "@/lib/market-sync";
import { shopifyGraphQL } from "@/lib/shopify";

export async function GET() {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  return Response.json(await marketSettings(ctx.vendor.id));
}

export async function PUT(request: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.entries(parsed.data).some(([code, row]) =>
    !configurableCountries.includes(code) || (row.enabled && !row.shipping) || (code === "JP" && row.shipping.includes(".")))) {
    return Response.json({ error: "Invalid sales markets" }, { status: 400 });
  }
  if (availableCountries.length) {
    try {
      const previous = await marketSettings(ctx.vendor.id);
      if (availableCountries.some(code => !!previous[code]?.enabled !== !!parsed.data[code]?.enabled)) {
        const {data:active}=await createAdminClient().from("product_jobs").select("id").eq("vendor_id",ctx.vendor.id)
          .in("state",["running","queued"]).neq("kind","audit").limit(1).throwOnError();
        if(active.length)return Response.json({error:"Product updates in progress"},{status:409});
        await updateMarketAccess(shopifyGraphQL, ctx.vendor.id, parsed.data, previous);
      }
    } catch {
      return Response.json({ error: "Catalog changes not confirmed. Retry to reconcile." }, { status: 502 });
    }
  }
  const { error } = await createAdminClient().from("vendor_markets").upsert({ vendor_id: ctx.vendor.id, settings: parsed.data });
  return new Response(null, { status: error ? 500 : 204 });
}
