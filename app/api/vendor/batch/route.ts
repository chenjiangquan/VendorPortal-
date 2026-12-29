import { z } from "zod";
import { normaliseDescriptionData, normaliseOverviewLines } from "@/lib/product-description";
import { after } from "next/server";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { marketSettings } from "@/lib/vendor-markets";
import { enabledMarkets, type Pricing } from "@/lib/market-pricing";
import { products, drainProducts } from "@/lib/product-jobs";
import { amount, changeSchema, plan, type Template } from "@/lib/product-batch";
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
  z.object({ action: z.literal("delete"), id: z.uuid() }),
  z.object({
    action: z.literal("template"),
    id: z.uuid().optional(),
    revision: z.uuid().optional(),
    name: z.string().trim().min(1).max(80),
    rates: z.record(z.string(), amount),
    apply: z.boolean(),
    confirmed: z.string().optional(),
  }),
]);
async function templates(vendor: string) {
  const db = createAdminClient();
  const { data } = await db
    .from("delivery_templates")
    .select("id,name,rates,revision")
    .eq("vendor_id", vendor)
    .order("name")
    .throwOnError();
  return data as Template[];
}
async function linked(vendor: string) {
  const out: { id: string; updated_at: string; market_pricing: Pricing }[] = [];
  for (let i = 0; ; i += 500) {
    const { data } = await createAdminClient()
      .from("vendor_products")
      .select("id,updated_at,market_pricing")
      .eq("vendor_id", vendor)
      .eq("status", "shopify_draft")
      .not("market_pricing", "is", null)
      .order("id")
      .range(i, i + 499)
      .throwOnError();
    out.push(...data);
    if (data.length < 500) return out;
  }
}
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
  const list = await templates(vendor);
  if (list.length && new URL(req.url).searchParams.has("counts")) {
    const all = await linked(vendor);
    for (const t of list)
      t.count = all.filter((p) =>
        Object.values(p.market_pricing).some((m) => m.template === t.id && m.revision === t.revision),
      ).length;
  }
  return Response.json(list);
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
  const [list, settings] = await Promise.all([templates(vendor), marketSettings(vendor)]);
  const batch = crypto.randomUUID(),
    enabled = enabledMarkets(settings);
  const jobs = [];
  let edit = null;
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
    if (a.action === "delete") {
      if (
        (await linked(vendor)).some((p) =>
          Object.values(p.market_pricing).some(
            (m) => m.template === a.id && m.revision === list.find((t) => t.id === a.id)?.revision,
          ),
        )
      )
        return fail("Template in use / 模板使用中");
      await db.from("delivery_templates").delete().eq("vendor_id", vendor).eq("id", a.id).throwOnError();
      return Response.json({});
    }
    if (a.action === "template") {
      if (!Object.keys(a.rates).length || Object.keys(a.rates).some((k) => !enabled.includes(k)))
        return fail("Check rates / 请检查运费");
      const existing = list.find((t) => t.id === a.id);
      if (!a.id) {
        await db
          .from("delivery_templates")
          .insert({ vendor_id: vendor, name: a.name, rates: a.rates })
          .throwOnError();
        return Response.json({});
      }
      if (!existing || existing.revision !== a.revision) return fail();
      const next = crypto.randomUUID();
      edit = { id: a.id, revision: a.revision, name: a.name, rates: a.rates, next };
      if (a.apply) {
        const affected = (await linked(vendor)).filter((p) =>
          Object.values(p.market_pricing).some((m) => m.template === a.id && m.revision === a.revision),
        );
        const snapshot = affected.map((p) => p.id + p.updated_at).join(",");
        if (!a.confirmed && affected.length) return Response.json({ snapshot, count: affected.length });
        if ((a.confirmed ?? "") !== snapshot) return fail();
        for (let i = 0; i < affected.length; i += 60) {
          const group = affected.slice(i, i + 60);
          for (const p of await products(
            vendor,
            group.map((x) => x.id),
          )) {
            if (!group.some((x) => x.id === p.id && x.updated_at === p.updated_at)) return fail();
            const markets: Pricing = p.market_pricing;
            for (const [code, m] of Object.entries(markets)) {
              if (m.template !== a.id || m.revision !== a.revision || !enabled.includes(code)) continue;
              if (!a.rates[code]) return fail(code + " missing rate / 缺少运费");
              for (const item of Object.values(m.items)) item.shipping = a.rates[code];
              m.revision = next;
              m.rate = a.rates[code];
            }
            jobs.push({
              id: p.id,
              batch,
              kind: "template",
              payload: { version: p.updated_at, patch: { markets }, variants: [], rows: [] },
            });
          }
        }
      }
    } else {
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
          list,
          currency,
          stocks: Object.fromEntries(stock.map((r) => [r.id, r.stock])),
        });
      }
      for (const c of a.changes) {
        const p = selected.find((p) => p.id === c.id)!;
        const payload = plan(
          p,
          c,
          settings,
          list.find((t) => t.id === c.template),
        );
        jobs.push({
          id: c.id,
          batch,
          kind: c.pause === undefined ? "edit" : c.pause ? "pause" : "resume",
          payload: { ...payload, version: c.version, rows: c.rows },
        });
      }
    }
    await db.rpc("queue_products", { factory: vendor, jobs, edit }).throwOnError();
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
