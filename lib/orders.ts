import { createAdminClient } from "@/lib/supabase/admin";
import { shopifyGraphQL } from "@/lib/shopify";
import { splitOrder, type SourceOrder } from "./order-split";
import { portalOrigin } from "./messaging";

type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
const info = "pageInfo { hasNextPage endCursor }";
const money = "{ shopMoney { amount currencyCode } }";
const header = `query Order($id:ID!) {
 order(id:$id) {
  id legacyResourceId name createdAt updatedAt cancelledAt displayFinancialStatus displayFulfillmentStatus
  customer { email displayName }
  shippingAddress { name address1 address2 city province country zip phone }
  taxesIncluded totalRefundedSet ${money} totalOutstandingSet ${money}
  refunds { id }
  fulfillments { id status deliveredAt }
 }
}`;

async function children<T>(id: string, type: string, field: string, selection: string) {
  const result: T[] = [];
  let after: string | null = null;
  do {
    const response: { node: { items: Page<T> } } = await shopifyGraphQL(
      `query Rows($id:ID!,$after:String){
     node(id:$id){ ... on ${type} {items:${field}(first:50,after:$after){nodes{${selection}} ${info}}}}
    }`,
      { id, after },
    );
    const page: Page<T> = response.node.items;
    result.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return result;
}

export async function enqueue(gid: string) {
  await createAdminClient()
    .from("order_jobs")
    .upsert({
      gid,
      revision: crypto.randomUUID(),
      due: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .throwOnError();
}

type Assignment = { line: string; target: string; previous: string | null };

async function prepareOrder(gid: string, move?: Assignment) {
  const db = createAdminClient();
  const { order } = await shopifyGraphQL<{ order: SourceOrder }>(header, { id: gid });
  if (!order) throw Error("Order inaccessible");
  order.lines = await children(
    gid,
    "Order",
    "lineItems",
    `id title sku vendor quantity currentQuantity originalTotalSet ${money}
    discountAllocations { allocatedAmountSet ${money} }
    product { id vendor tags metafield(namespace:"vendor_portal",key:"vendor_id"){value} } variant { id }`,
  );
  for (const f of order.fulfillments)
    f.items = f.deliveredAt
      ? await children(f.id, "Fulfillment", "fulfillmentLineItems", "quantity lineItem { id }")
      : [];
  for (const r of order.refunds)
    r.items = await children(
      r.id,
      "Refund",
      "refundLineItems",
      `quantity lineItem {id} subtotalSet ${money} totalTaxSet ${money}`,
    );
  const [vendors, assigned, previous] = await Promise.all([
    db.from("vendors").select("id,shopify_vendor_name,commission_rate").eq("status", "active").throwOnError(),
    db.from("order_exceptions").select("line_id,assigned").eq("gid", gid).throwOnError(),
    db
      .from("vendor_orders")
      .select("id,updated_at,vendor_id,vendor_order_items(shopify_line_item_id)")
      .eq("shopify_order_gid", gid)
      .throwOnError(),
  ]);
  const owners = new Map<string, string>();
  for (const v of previous.data)
    for (const row of v.vendor_order_items) owners.set(row.shopify_line_item_id, v.vendor_id);
  if (move && (owners.get(move.line) ?? null) !== move.previous)
    throw Error("Assignment changed. Refresh and retry.");
  for (const row of assigned.data) if (row.assigned) owners.set(row.line_id, row.assigned);
  if (move) owners.set(move.line, move.target);
  const doc = splitOrder(order, vendors.data, owners);
  return { doc, snapshot: Object.fromEntries(previous.data.map((v) => [v.id, v.updated_at])) };
}

export async function applyAdminOrder(gid: string, actor: string, move?: Assignment) {
  const { doc, snapshot } = await prepareOrder(gid, move);
  const { error } = await createAdminClient().rpc("admin_apply_order", {
    doc,
    snapshot,
    actor,
    change_line: move?.line ?? null,
    target: move?.target ?? null,
  });
  if (error) throw Error(error.code === "PGRST202" ? "Apply database migration 016 first." : error.message);
  if (move) await sendMail();
  return doc.unmatched.length;
}

export async function historyPage(after: string | null, actor: string) {
  const { orders, currentAppInstallation } = await shopifyGraphQL<{
    orders: Page<{ id: string }>;
    currentAppInstallation: { accessScopes: { handle: string }[] };
  }>(
    `query History($after:String){
    currentAppInstallation { accessScopes { handle } }
    orders(first:3,after:$after,sortKey:ID){nodes{id} ${info}}
  }`,
    { after },
  );
  if (!currentAppInstallation.accessScopes.some((s) => s.handle === "read_all_orders"))
    throw Error("Shopify read_all_orders permission required.");
  let unmatched = 0;
  for (const { id } of orders.nodes) unmatched += await applyAdminOrder(id, actor);
  return {
    checked: orders.nodes.length,
    unmatched,
    next: orders.pageInfo.hasNextPage ? orders.pageInfo.endCursor : null,
  };
}

async function processJob(gid: string, revision: string) {
  const db = createAdminClient();
  const { doc } = await prepareOrder(gid);
  await db.rpc("apply_order", { doc: { ...doc, revision } }).throwOnError();
  await db.from("order_jobs").delete().eq("gid", gid).eq("revision", revision).throwOnError();
  return doc.parts.length;
}

export async function drainOrders(gid?: string) {
  const db = createAdminClient();
  const query = db
    .from("order_jobs")
    .select("gid,revision")
    .lte("due", new Date().toISOString())
    .order("due")
    .limit(10);
  const { data } = await (gid ? query.eq("gid", gid) : query).throwOnError();
  let orderCount = 0;
  for (const job of data) {
    try {
      orderCount += await processJob(job.gid, job.revision);
    } catch (e) {
      await db
        .from("order_jobs")
        .update({
          error: e instanceof Error ? e.message.slice(0, 300) : "Sync failed",
          due: new Date(Date.now() + 60000).toISOString(),
        })
        .eq("gid", job.gid)
        .eq("revision", job.revision)
        .throwOnError();
    }
  }
  await sendMail();
  return orderCount;
}

async function sendMail() {
  const db = createAdminClient();
  const { data } = await db
    .from("order_mail")
    .select("*,vendors(email)")
    .is("sent_at", null)
    .lte("due", new Date().toISOString())
    .order("due")
    .limit(15)
    .throwOnError();
  for (const m of data) {
    const { data: claim } = await db
      .from("order_mail")
      .update({ due: new Date(Date.now() + 300000).toISOString() })
      .eq("id", m.id)
      .eq("due", m.due)
      .is("sent_at", null)
      .select("id");
    if (!claim?.length) continue;
    try {
      const to = m.vendor_id ? m.vendors?.email : process.env.ORDER_ADMIN_EMAIL;
      const key = process.env.MESSAGE_RESEND_API_KEY,
        from = process.env.MESSAGE_EMAIL_FROM;
      if (!key || !from || !to) throw Error("Missing email configuration");
      const link = portalOrigin() + m.path;
      const escape = (s: string) =>
        s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
          "Idempotency-Key": "portal-" + m.id,
        },
        body: JSON.stringify({
          to: [to],
          from,
          subject: "Direct Source Home | " + m.subject,
          text: m.subject + "\n" + m.body + "\n" + link,
          html: `<div style="max-width:540px;margin:auto;font:16px/1.6 Arial;color:#18251f;padding:24px"><strong style="color:#103f27">Direct Source Home · Vendor Portal</strong><h2>${escape(m.subject)}</h2><p>${escape(m.body)}</p><a style="display:inline-block;background:#103f27;color:white;padding:10px 18px;border-radius:6px" href="${link}">Open Vendor Portal</a></div>`,
        }),
      });
      if (!result.ok) throw Error("Email rejected " + result.status);
      await db
        .from("order_mail")
        .update({ sent_at: new Date().toISOString(), error: null })
        .eq("id", m.id)
        .throwOnError();
    } catch (e) {
      await db
        .from("order_mail")
        .update({ error: e instanceof Error ? e.message : "Mail failed" })
        .eq("id", m.id);
    }
  }
}

export async function syncShopifyOrders(daysBack?: number) {
  const db = createAdminClient();
  const { data: s } = await db.from("order_sync_state").select("*").single().throwOnError();
  const now = Date.now(),
    end = new Date(now).toISOString();
  const full = !!daysBack || !s.reconciled || now - Date.parse(s.reconciled) > 86400000;
  const since = s.watermark ? Date.parse(s.watermark) - 300000 : now - 30 * 86400000;
  const start = new Date(full ? Math.min(since, now - (daysBack || 30) * 86400000) : since).toISOString();
  let after: string | null = null;
  do {
    const { orders }: { orders: Page<{ id: string; updatedAt: string }> } = await shopifyGraphQL(
      `query Updates($after:String,$query:String!){
      orders(first:100,after:$after,sortKey:UPDATED_AT,query:$query){nodes{id updatedAt} ${info}}}`,
      { after, query: `updated_at:>='${start}' updated_at:<='${end}'` },
    );
    if (orders.nodes.length) {
      const { data: existing } = await db
        .from("vendor_orders")
        .select("shopify_order_gid,source_updated")
        .in(
          "shopify_order_gid",
          orders.nodes.map((o) => o.id),
        )
        .throwOnError();
      const jobs = orders.nodes
        .filter(
          (o) =>
            daysBack ||
            !existing.some(
              (r) => r.shopify_order_gid === o.id && Date.parse(r.source_updated) >= Date.parse(o.updatedAt),
            ),
        )
        .map((o) => ({ gid: o.id }));
      if (jobs.length) await db.from("order_jobs").upsert(jobs, { ignoreDuplicates: true }).throwOnError();
    }
    after = orders.pageInfo.hasNextPage ? orders.pageInfo.endCursor : null;
  } while (after);
  await db
    .from("order_sync_state")
    .update({ watermark: end, ...(full ? { reconciled: end } : {}) })
    .eq("id", 1)
    .throwOnError();
  const orderCount = await drainOrders();
  const { count } = await db.from("order_jobs").select("gid", { head: true, count: "exact" });
  return { orderCount, queued: count };
}
