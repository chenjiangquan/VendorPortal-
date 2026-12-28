import { marketError } from "@/lib/vendor-markets";
import { availableCountries, pricingSchema } from "@/lib/market-pricing";
import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

const snapshot = z.object({
  market_pricing: pricingSchema.optional(),
  title: z.string(), overview: z.string(), sku: z.string(), price: z.string(),
  compare_at_price: z.string(), stock: z.string(), has_variants: z.boolean(),
  category: z.string(), category_id: z.string(), shopify_category_id: z.string(),
  details: z.array(z.object({ id: z.string(), label: z.string(), value: z.string(), locked: z.boolean().optional() })),
  options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })).max(3),
  product_variants: z.array(z.record(z.string(), z.union([z.number(), z.string(), z.null()]))),
  product_images: z.array(z.object({
    id: z.string(), url: z.string().url(), storage_path: z.string(), alt_text: z.string().nullish(),
    position: z.number().optional(), action: z.literal("add")
  }))
});

export async function POST(request: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const parsed = z.object({ revision: z.string().uuid().nullable(), snapshot: snapshot.nullable() })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { revision, snapshot: data } = parsed.data;
  const vendor = ctx.vendor.id;
  if (data) {
    const issue = await marketError(vendor, data, !!availableCountries.length);
    if (issue) return Response.json({ error: issue }, { status: 400 });
  }
  if (data?.product_images.some(img => img.storage_path
    ? !img.storage_path.startsWith(vendor + "/pending/") || img.storage_path.includes("..")
    : !img.url.startsWith("https://") || new URL(img.url).hostname.endsWith(".supabase.co")))
    return new Response(null, { status: 400 });
  const table = createAdminClient().from("product_autosaves");
  const next = { revision: crypto.randomUUID(), snapshot: data };
  if (!data && !revision) return new Response(null, { status: 400 });
  // Compare revisions so a second tab cannot overwrite a newer draft.
  const query = revision
    ? (data ? table.update(next) : table.delete()).eq("vendor_id", vendor).eq("revision", revision)
    : table.insert({ vendor_id: vendor, ...next });
  const result = await query.select("revision").maybeSingle();
  if (result.error || !result.data) return new Response(null, { status: result.error && result.error.code !== "23505" ? 500 : 409 });
  return Response.json(result.data);
}
