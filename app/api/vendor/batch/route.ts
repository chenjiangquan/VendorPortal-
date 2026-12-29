import { z } from "zod";
import { normaliseDescriptionData, normaliseOverviewLines } from "@/lib/product-description";
import { after } from "next/server";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { marketSettings } from "@/lib/vendor-markets";
import { products, drainProducts } from "@/lib/product-jobs";
import { changeSchema, plan } from "@/lib/product-batch";
import { inventory } from "@/lib/vendor-inventory";
import { getDefaultShopifyLocationId, shopifyGraphQL } from "@/lib/shopify";

export const maxDuration = 60;
const ids = z.array(z.uuid()).min(1).max(100);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("load"), ids }),
  z.object({
    action: z.literal("review"),
    items: z
      .array(
        z.object({
          id: z.uuid(),
          version: z.string(),
          overview: z.string().trim().min(1).max(5000).optional(),
          skus: z.record(z.uuid(), z.string().trim().min(1).max(100)),
        }),
      )
      .min(1)
      .max(100),
  }),
  z.object({ action: z.literal("save"), changes: z.array(changeSchema).min(1).max(100) }),
]);
export async function GET(req: Request) {
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const vendor = ctx.vendor.id,
    batch = new URL(req.url).searchParams.get("batch");
  if (batch) {
    if (batch === "latest") {
      const { data } = await createAdminClient()
        .from("product_jobs")
        .select("batch")
        .eq("vendor_id", vendor)
        .in("kind", ["edit", "pause", "resume", "template"])
        .gte("created_at", new Date(Date.now() - 86400000).toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
        .throwOnError();
      return Response.json({ batch: data?.batch });
    }
    if (!z.uuid().safeParse(batch).success) return new Response(null, { status: 400 });
    const { data } = await createAdminClient()
      .from("product_jobs")
      .select("state")
      .eq("vendor_id", vendor)
      .in("kind", ["edit", "pause", "resume", "template"])
      .eq("batch", batch)
      .throwOnError();
    return Response.json(data.map((r) => r.state));
  }
  return Response.json([]);
}
export async function POST(req: Request) {
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  const fail = (error = "Refresh and retry / 请刷新后重试") => Response.json({ error }, { status: 409 });
  if (!parsed.success) return fail("Invalid data / 请检查填写的数据");
  const a = parsed.data,
    vendor = ctx.vendor.id,
    db = createAdminClient();
  const settings = await marketSettings(vendor);
  const batch = crypto.randomUUID();
  const jobs = [];
  try {
    if (a.action === "review") {
      const selected = await products(
        vendor,
        a.items.map((x) => x.id),
      );
      const requests = selected.map((p) => {
        const item = a.items.find((x) => x.id === p.id)!;
        const rows = p.has_variants ? p.product_variants : [p];
        if (
          item.version !== p.updated_at ||
          Object.keys(item.skus).some((id) => !rows.some((r) => r.id === id))
        )
          throw Error("Refresh / 请刷新");
        const description_data = normaliseDescriptionData(p.description_data);
        if (item.overview) description_data.overview = normaliseOverviewLines(item.overview);
        return {
          product_id: p.id,
          vendor_id: vendor,
          request_type: "edit",
          reason: "Bulk edit · SKU / Overview",
          proposed_data: {
            title: p.title,
            price: p.price,
            stock: p.stock,
            sku: item.skus[p.id] ?? p.sku,
            category: p.category,
            description_data,
            batchContent: item,
          },
        };
      });
      await db.from("product_change_requests").insert(requests).throwOnError();
      return Response.json({ review: true });
    }
    const selected = await products(vendor, a.action === "load" ? a.ids : a.changes.map((c) => c.id));
    if (a.action === "load") {
      const legacy = selected.some((p) => !p.market_pricing);
      const currency = legacy
        ? (await shopifyGraphQL<{ shop: { currencyCode: string } }>("query{shop{currencyCode}}")).shop
            .currencyCode
        : "";
      const stock = await getDefaultShopifyLocationId()
        .then((loc) => inventory(vendor, loc.locationId, a.ids))
        .catch(() => []);
      return Response.json({
        selected,
        settings,
        currency,
        stocks: Object.fromEntries(stock.map((r) => [r.id, r.stock])),
      });
    }
    for (const c of a.changes) {
      const p = selected.find((p) => p.id === c.id)!;
      const payload = plan(p, c, settings);
      jobs.push({
        id: c.id,
        batch,
        kind: c.pause === undefined ? "edit" : c.pause ? "pause" : "resume",
        payload: { ...payload, version: c.version, rows: c.rows },
      });
    }
    await db.rpc("queue_products", { factory: vendor, jobs, edit: null }).throwOnError();
    if (jobs.length)
      after(async () => {
        await drainProducts();
      });
    return Response.json({ batch: jobs.length ? batch : null });
  } catch (e) {
    return fail(
      e instanceof Error && e.message.includes(" / ")
        ? e.message
        : "Check pending changes, rates or duplicate name / 请检查待处理任务、报价或重名模板",
    );
  }
}
