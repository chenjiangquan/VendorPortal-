import { marketSettings } from "@/lib/vendor-markets";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { configurableCountries, settingsSchema } from "@/lib/market-pricing";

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
  const { error } = await createAdminClient().from("vendor_markets").upsert({ vendor_id: ctx.vendor.id, settings: parsed.data });
  return new Response(null, { status: error ? 500 : 204 });
}
