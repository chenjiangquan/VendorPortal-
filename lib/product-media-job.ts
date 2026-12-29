import { createAdminClient } from "./supabase/admin";
import { shopifyGraphQL } from "./shopify";
import { inspectProduct } from "./market-sync";
import { syncGallery, type Photo } from "./product-media";
import { removeUnusedPhotos } from "./remove-unused-photos";

export type ImagePlan = { before: Photo[]; wanted: Photo[]; gid: string };
type Request = {
  product_id: string;
  vendor_id: string;
  vendor_products: { shopify_product_gid: string };
  proposed_data: { product_images?: Photo[] };
};

export async function planImages(request: Request): Promise<ImagePlan | null> {
  const incoming = request.proposed_data.product_images;
  if (!incoming) return null;
  const db = createAdminClient();
  const { data: before } = await db
    .from("product_images")
    .select("id,url,storage_path,alt_text,position")
    .eq("product_id", request.product_id)
    .eq("vendor_id", request.vendor_id)
    .order("position")
    .throwOnError();
  const wanted = incoming
    .filter((p: Photo & { action?: string }) => p.action !== "remove")
    .sort((a, b) => a.position - b.position)
    .map((p, position) => {
      const existing = before.find(
        (b) => b.url === p.url || (b.id === p.id && b.storage_path && b.storage_path === p.storage_path),
      );
      const alt_text = String(p.alt_text ?? "");
      if (existing) return { ...existing, position, alt_text };
      const path = p.storage_path;
      if (
        !path ||
        !path.startsWith(request.vendor_id + "/pending/") ||
        !/^[a-f0-9-]{36}\.(jpe?g|webp|png)$/i.test(path.split("/")[2]) ||
        path.split("/").length !== 3 ||
        db.storage.from("product-images").getPublicUrl(path).data.publicUrl !== p.url
      )
        throw Error("Invalid or stale image. Refresh the product and resubmit.");
      return { id: crypto.randomUUID(), position, url: p.url, storage_path: path, alt_text };
    });
  if (
    before.length === wanted.length &&
    wanted.every((p, i) => p.id === before[i].id && p.alt_text === (before[i].alt_text ?? ""))
  )
    return null;
  if (!wanted.length || new Set(wanted.map((p) => p.url)).size !== wanted.length)
    throw Error("Provide at least one image without duplicates.");
  return { before, wanted, gid: request.vendor_products.shopify_product_gid };
}

export async function saveImages(product_id: string, vendor_id: string, plan: ImagePlan, urls: string[]) {
  const db = createAdminClient();
  const { before, wanted } = plan;
  // Stable server-assigned ids make retries safe after a partial database write.
  await db
    .from("product_images")
    .upsert(
      wanted.map((p, i) => ({
        ...p,
        product_id,
        vendor_id,
        url: urls[i],
        storage_path: plan.gid ? null : p.storage_path,
      })),
    )
    .throwOnError();
  const removed = before.filter((p) => !wanted.some((w) => w.id === p.id));
  if (removed.length)
    await db
      .from("product_images")
      .delete()
      .eq("product_id", product_id)
      .eq("vendor_id", vendor_id)
      .in(
        "id",
        removed.map((p) => p.id),
      )
      .throwOnError();
  const paths = new Set<string>();
  for (const p of plan.gid ? [...before, ...wanted] : removed) {
    const path = p.storage_path;
    if (path?.startsWith(vendor_id + "/") && !path.includes("..") && !/[\\%?#]/.test(path)) paths.add(path);
  }
  await removeUnusedPhotos(db, vendor_id, paths);
}

export async function runImageJob(job: {
  id: string;
  product_id: string;
  vendor_id: string;
  payload: ImagePlan;
}) {
  const db = createAdminClient();
  const { product_id, vendor_id, payload } = job;
  const { data: r } = await db
    .from("product_change_requests")
    .select("status")
    .eq("id", job.id)
    .eq("product_id", product_id)
    .eq("vendor_id", vendor_id)
    .single()
    .throwOnError();
  if (r.status !== "approved") throw Error("Image request is not approved");
  const { data: p } = await db
    .from("vendor_products")
    .select("id,vendor_id,market_pricing,shopify_product_gid")
    .eq("id", product_id)
    .eq("vendor_id", vendor_id)
    .eq("shopify_product_gid", payload.gid)
    .eq("status", "shopify_draft")
    .single()
    .throwOnError();
  await inspectProduct(shopifyGraphQL, p, !p.market_pricing);
  const urls = await syncGallery(shopifyGraphQL, payload.gid, payload.before, payload.wanted);
  await saveImages(product_id, vendor_id, payload, urls);
}
