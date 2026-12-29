import { createAdminClient } from "./supabase/admin";
import { runImageJob, type ImagePlan } from "./product-media-job";
import { inventory } from "./vendor-inventory";
import { getDefaultShopifyLocationId, setInventoryQuantity, shopifyGraphQL as graph } from "./shopify";
import { inspectProduct, syncDraftMarkets } from "./market-sync";
import { marketSettings } from "./vendor-markets";
import {
  catalogs,
  countryAccess,
  limitCatalogs,
  membership,
  requireActiveCatalogs,
  writePrices,
} from "./shopify-catalogs";
import { enabledMarkets, priceKey, total } from "./market-pricing";
import { type Patch, type Product, type Change } from "./product-batch";

export const productFields =
  "id,vendor_id,title,updated_at,vendor_paused,category,description_data,price,stock,sku,compare_at_price,shopify_product_gid,shopify_variant_gid,has_variants,market_pricing,product_variants(id,sku,option1_value,option2_value,option3_value,price,compare_at_price,stock,shopify_variant_gid),product_change_requests(status)";
export async function products(vendor: string, ids: string[]) {
  const { data } = await createAdminClient()
    .from("vendor_products")
    .select(productFields)
    .eq("vendor_id", vendor)
    .eq("status", "shopify_draft")
    .in("id", ids)
    .not("shopify_product_gid", "is", null)
    .throwOnError();
  if (
    data.length !== ids.length ||
    data.some((p) => p.product_change_requests.some((r) => r.status === "pending"))
  )
    throw Error("Select live products without pending requests / 请选择没有待审核申请的在线产品");
  return data;
}
type Job = {
  id: string;
  vendor_id: string;
  product_id: string;
  kind: "create" | "audit" | "pause" | "resume" | "edit" | "template";
  attempts: number;
  payload: { version: string; patch: Patch; variants: Patch[]; rows: Change["rows"]; started?: boolean };
};
type Fixed = {
  variant: { id: string };
  price: { amount: string; currencyCode: string };
  compareAtPrice: { amount: string } | null;
};
type ImageJob = Omit<Job,"kind"|"payload"> & {kind:"images";payload:ImagePlan};
async function execute(job: Job | ImageJob) {
  const db = createAdminClient(),
    audit = job.kind === "audit";
  await db
    .from("vendors")
    .select("id")
    .eq("id", job.vendor_id)
    .eq("status", "active")
    .single()
    .throwOnError();
  if (job.kind === "images") {
    await runImageJob(job);
    await db.from("product_jobs").update({state:"done",detail:null,payload:{}})
      .eq("id",job.id).eq("attempts",job.attempts).throwOnError();
    return;
  }
  const payload = job.payload;
  if (job.kind === "create") {
    // A timed-out create may already exist remotely. Never repeat productCreate.
    const { data: source } = await db
      .from("vendor_products")
      .select("id,vendor_id,status,shopify_product_gid,has_variants,market_pricing")
      .eq("id", job.product_id)
      .eq("vendor_id", job.vendor_id)
      .single()
      .throwOnError();
    if (!source.shopify_product_gid)
      throw Error("Creation not confirmed. Check Shopify before submitting again.");
    if (source.status === "submitted" && source.market_pricing) {
      await requireActiveCatalogs(graph);
      await syncDraftMarkets(graph, source);
      await db
        .from("vendor_products")
        .update({ status: "shopify_draft" })
        .eq("id", source.id)
        .eq("status", "submitted")
        .select()
        .single()
        .throwOnError();
    } else if (source.status !== "shopify_draft") throw Error("Check product status");
    await db
      .from("product_jobs")
      .update({ state: "done", detail: null })
      .eq("id", job.id)
      .eq("attempts", job.attempts)
      .throwOnError();
    return;
  }
  const [p] = await products(job.vendor_id, [job.product_id]);
  const gid = p.shopify_product_gid,
    patch: Patch = payload.patch ?? {},
    variants = payload.variants ?? [];
  if (!audit && payload.version !== p.updated_at) throw Error("Product changed since confirmation");
  const remote = await inspectProduct(graph, p, !p.market_pricing);
  const local = p.has_variants ? p.product_variants : [p],
    nodes = remote.variants.nodes;
  if (
    !nodes.length ||
    nodes.length !== local.length ||
    remote.variants.pageInfo.hasNextPage ||
    local.some((r) => !nodes.some((n) => n.id === r.shopify_variant_gid))
  )
    throw Error("Variant mapping mismatch");
  if (!["ACTIVE", "DRAFT"].includes(remote.status)) throw Error("Product is not available");
  if (p.vendor_paused && remote.status !== "DRAFT" && !(patch.paused === false && payload.started))
    throw Error("Unexpected publication status");
  if (patch.paused === true && remote.status !== "ACTIVE" && !payload.started)
    throw Error("Cannot pause an unpublished draft");
  if (patch.paused === false && !p.vendor_paused) throw Error("Cannot publish a draft");
  if (patch.paused === false) {
    const { data: last } = await db
      .from("product_jobs")
      .select("kind")
      .eq("product_id", p.id)
      .eq("state", "done")
      .in("kind", ["pause", "resume"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .throwOnError();
    if (last?.kind !== "pause") throw Error("No approved pause to reverse");
  }
  if (patch.status && !payload.started) {
    await db
      .from("product_jobs")
      .update({ payload: { ...payload, started: true } })
      .eq("id", job.id)
      .eq("attempts", job.attempts)
      .select()
      .single()
      .throwOnError();
  }
  if (p.market_pricing && (audit || patch.markets || patch.paused === false)) {
    await requireActiveCatalogs(graph);
    const enabled = enabledMarkets(await marketSettings(p.vendor_id));
    const old = (p as Product).market_pricing!,
      markets = patch.markets ?? old;
    const before = countryAccess(Object.keys(old), enabled),
      allowed = countryAccess(Object.keys(markets), enabled);
    const actual = await membership(graph, gid);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));
    if (!same(actual, before) && !same(actual, allowed)) throw Error("Catalog membership drift");
    if (!allowed.length && patch.paused === false) throw Error("No enabled country");
    for (let offset = 0; offset < allowed.length; offset += 4) {
      await Promise.all(
        allowed.slice(offset, offset + 4).map(async (code) => {
          const market = markets[code],
            prior = old[code];
          const changed = !audit && !!patch.markets && JSON.stringify(market) !== JSON.stringify(prior);
          if (!changed && !audit && patch.paused !== false) return;
          const result = await graph<{ priceList: { prices: { nodes: Fixed[] } } }>(
            `query($id:ID!,$filter:String!){priceList(id:$id){prices(first:100,originType:FIXED,query:$filter){nodes{variant{id} price{amount currencyCode} compareAtPrice{amount}}}}}`,
            {
              id: "gid://shopify/PriceList/" + catalogs[code].priceList,
              filter: "product_id:" + gid.split("/").pop(),
            },
          );
          const prices = nodes.flatMap((n) => {
            const [option1_value, option2_value, option3_value] = p.has_variants
              ? n.selectedOptions.map((x) => x.value)
              : [];
            const key = priceKey({ option1_value, option2_value, option3_value }),
              item = market.items[key];
            if (!item || !item.price || !item.shipping) throw Error(code + " incomplete price");
            const current = result.priceList.prices.nodes.find((x) => x.variant.id === n.id);
            const matches = (v: typeof item) =>
              v &&
              current?.price.currencyCode === market.currency &&
              Number(current.price.amount) === Number(total(v.price, v.shipping)) &&
              Number(current.compareAtPrice?.amount ?? 0) ===
                (v.compare ? Number(total(v.compare, v.shipping)) : 0);
            if (matches(item)) return [];
            if (!changed || (prior && !matches(prior.items[key]))) throw Error(code + " fixed price drift");
            const money = (v: string) => ({ amount: total(v, item.shipping), currencyCode: market.currency });
            return [
              {
                variantId: n.id,
                price: money(item.price),
                ...(item.compare ? { compareAtPrice: money(item.compare) } : {}),
              },
            ];
          });
          if (prices.length) await writePrices(graph, code, gid, prices);
        }),
      );
    }
    if (!same(before, allowed)) await limitCatalogs(graph, gid, allowed);
  }
  const edits = p.has_variants ? variants : [{ ...patch, id: p.id }];
  if (!p.market_pricing) {
    const updates = local.flatMap((r) => {
      const node = nodes.find((n) => n.id === r.shopify_variant_gid)!;
      const target = edits.find((v) => v.id === r.id);
      if (!audit && target?.price === undefined) return [];
      if (
        target?.price !== undefined &&
        Number(node.price) === target.price &&
        Number(node.compareAtPrice) === Number(target.compare)
      )
        return [];
      if (
        Number(node.price) !== Number(r.price) ||
        Number(node.compareAtPrice) !== Number(r.compare_at_price)
      )
        throw Error("Base price drift");
      return audit
        ? []
        : [
            {
              id: node.id,
              price: String(target!.price),
              compareAtPrice: target!.compare == null ? null : String(target!.compare),
            },
          ];
    });
    if (updates.length) {
      const { productVariantsBulkUpdate: r } = await graph<{
        productVariantsBulkUpdate: {
          userErrors: unknown[];
          productVariants: { id: string; price: string; compareAtPrice: string | null }[];
        };
      }>(
        `mutation($id:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$variants){userErrors{message} productVariants{id price compareAtPrice}}}`,
        { id: gid, variants: updates },
      );
      if (
        r.userErrors.length ||
        updates.some(
          (x) =>
            !r.productVariants.some(
              (y) =>
                y.id === x.id &&
                Number(y.price) === Number(x.price) &&
                Number(y.compareAtPrice) === Number(x.compareAtPrice),
            ),
        )
      )
        throw Error("Base price update failed");
    }
  }
  if (edits.some((v) => v.stock !== undefined)) {
    const location = (await getDefaultShopifyLocationId()).locationId;
    const stocks = await inventory(job.vendor_id, location, [p.id]);
    for (const v of edits) {
      if (v.stock === undefined) continue;
      const stock = stocks.find((s) => s.id === v.id),
        expected = payload.rows.find((s) => s.id === v.id)?.before;
      if (!stock || stock.stock == null) throw Error("Inventory unavailable");
      if (stock.stock === v.stock) continue;
      if (stock.stock !== expected) throw Error("Inventory changed");
      await setInventoryQuantity(stock.item, location, v.stock, p.id, expected);
    }
  }
  if (patch.status && remote.status !== patch.status) {
    const { productUpdate: r } = await graph<{
      productUpdate: { product: { status: string }; userErrors: unknown[] };
    }>(
      `mutation($product:ProductUpdateInput!){productUpdate(product:$product){product{status} userErrors{message}}}`,
      { product: { id: gid, status: patch.status } },
    );
    if (r.userErrors.length || r.product?.status !== patch.status) throw Error("Publication failed");
  }
  await db
    .rpc("finish_product_job", { job: job.id, attempt: job.attempts, patch, lines: variants })
    .throwOnError();
}

export async function drainProducts(imageRequest?: string) {
  const db = createAdminClient(),
    start = Date.now();
  let processed = 0;
  while (Date.now() - start < 39000 && processed < 20) {
    const query = db
      .from("product_jobs")
      .select("id,attempts")
      .in("state", ["queued", "running"])
      .lte("due", new Date().toISOString());
    if (imageRequest) query.eq("id",imageRequest).eq("kind","images");
    const {data:next}=await query
      .order("due")
      .limit(1)
      .maybeSingle()
      .throwOnError();
    if (!next) break;
    const { data: job } = await db
      .from("product_jobs")
      .update({
        state: "running",
        attempts: next.attempts + 1,
        due: new Date(Date.now() + 120000).toISOString(),
      })
      .eq("id", next.id)
      .eq("attempts", next.attempts)
      .in("state", ["queued", "running"])
      .select()
      .maybeSingle()
      .throwOnError();
    if (!job) continue;
    try {
      if (job.attempts > 4) throw Error("Worker timeout");
      await execute(job);
    } catch (e) {
      const retry = job.attempts < 4;
      await db
        .from("product_jobs")
        .update({
          state: retry ? "queued" : "failed",
          due: new Date(Date.now() + ([1, 5, 15][job.attempts - 1] ?? 0) * 60000).toISOString(),
          detail: e instanceof Error ? e.message.slice(0, 240) : "Sync failed",
        })
        .eq("id", job.id)
        .eq("state", "running")
        .eq("attempts", job.attempts)
        .throwOnError();
    }
    processed++;
  }
  if (!imageRequest) await notifyFailures();
  return processed;
}

async function notifyFailures() {
  const db = createAdminClient();
  const { data } = await db
    .from("product_jobs")
    .select("id,detail")
    .eq("state", "failed")
    .eq("notified", false)
    .order("id")
    .limit(500)
    .throwOnError();
  if (!data.length) return;
  const { data: admin } = await db
    .from("app_settings")
    .select("value")
    .eq("key", "message_support_admin_id")
    .single()
    .throwOnError();
  await db.from("profiles").select("id").eq("id", admin.value).eq("role", "admin").single().throwOnError();
  const to = (await db.auth.admin.getUserById(admin.value)).data.user?.email;
  const key = process.env.MESSAGE_RESEND_API_KEY,
    from = process.env.MESSAGE_EMAIL_FROM;
  if (!to || !key || !from) throw Error("Notification unavailable");
  const groups = new Map<string, number>();
  for (const row of data) {
    const reason = row.detail || "Sync failed";
    groups.set(reason, (groups.get(reason) ?? 0) + 1);
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "Idempotency-Key": "sync-" + data[0].id + "-" + data.length,
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Direct Source Home | " + data.length + " product sync failures",
      text: [
        "Product sync failed after three retries.",
        ...Array.from(groups, ([k, n]) => n + " × " + k),
        "https://vendors.directsourcehome.com/admin/sync",
      ].join("\n"),
    }),
  });
  if (res.ok)
    await db
      .from("product_jobs")
      .update({ notified: true })
      .in(
        "id",
        data.map((r) => r.id),
      )
      .throwOnError();
}
