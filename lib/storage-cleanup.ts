import { createAdminClient } from "@/lib/supabase/admin";
import { shopifyGraphQL } from "@/lib/shopify";
import { matchPhoto, type MediaPhoto } from "@/lib/shopify-photo-match";
import { removeUnusedPhotos } from "@/lib/remove-unused-photos";

async function productMedia(id: string) {
  const photos: MediaPhoto[] = [];
  let after: string | null = null;
  do {
    const data: { product: { media: { nodes: MediaPhoto[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } | null } =
      await shopifyGraphQL(`query CleanupPhotos($id: ID!, $after: String) {
        product(id: $id) {
          media(first: 100, after: $after) {
            nodes { ... on MediaImage { status createdAt image { url } } }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`, { id, after });
    if (!data.product) return [];
    const { nodes, pageInfo } = data.product.media;
    photos.push(...nodes);
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after);
  return photos;
}

async function readable(url: string) {
  const response = await fetch(url, {
    method: "HEAD", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000)
  });
  return response.ok && response.headers.get("content-type")?.startsWith("image/") &&
    response.headers.get("content-length") !== "0";
}

// One product per invocation keeps the work bounded on serverless hosts.
export async function cleanupSyncedProductImages(after: string | null, preview: boolean) {
  const db = createAdminClient();
  const cutoff = Date.now() - 86400000;
  const before = new Date(cutoff).toISOString();
  let query = db.from("vendor_products")
    .select("id,vendor_id,shopify_product_gid,product_images!inner(id,url,storage_path,created_at)")
    .eq("status", "shopify_draft").not("shopify_product_gid", "is", null)
    .lte("shopify_created_at", before).lte("product_images.created_at", before)
    .not("product_images.storage_path", "is", null).neq("product_images.storage_path", "");
  if (after) query = query.gt("id", after);
  const { data: product, error } = await query.order("id").limit(1).maybeSingle();
  if (error) throw error;
  if (!product) return { next: null };
  try {
    return await migrateProduct(db, product, cutoff, preview);
  } catch (error) {
    console.error("Image cleanup deferred", product.id, error);
    return { next: product.id, failed: true };
  }
}

async function migrateProduct(db: ReturnType<typeof createAdminClient>, product: {
  id: string; vendor_id: string; shopify_product_gid: string;
  product_images: { id: string; url: string; storage_path: string }[];
}, cutoff: number, preview: boolean) {
  const result = { next: product.id, checked: product.product_images.length, verified: 0, migrated: 0 };
  const { data: pending, error: requestError } = await db.from("product_change_requests")
    .select("id").eq("product_id", product.id).eq("status", "pending").limit(1);
  if (requestError) throw requestError;
  if (pending.length) return result;

  const media = await productMedia(product.shopify_product_gid);
  const bucket = db.storage.from("product-images");
  const migrated = new Map<string, string>();
  for (let i = 0; i < product.product_images.length; i += 6) {
    const batch = await Promise.allSettled(product.product_images.slice(i, i + 6).map(async photo => {
      const path = photo.storage_path;
      const url = matchPhoto(path, product.vendor_id, media, cutoff);
      if (!url || (photo.url !== bucket.getPublicUrl(path).data.publicUrl && photo.url !== url)) return;
      if (!await readable(url)) return;
      result.verified++;
      if (preview) return;
      // Keep the path until Storage succeeds so an interrupted run can retry.
      const updated = await db.from("product_images").update({ url })
        .eq("id", photo.id).eq("product_id", product.id).eq("vendor_id", product.vendor_id)
        .eq("url", photo.url).eq("storage_path", path).select("id").maybeSingle();
      if (updated.error) throw updated.error;
      if (updated.data) migrated.set(photo.id, path);
    }));
    for (const item of batch) if (item.status === "rejected") throw item.reason;
  }
  if (!migrated.size) return result;
  const ids = [...migrated.keys()];
  await removeUnusedPhotos(db, product.vendor_id, new Set(migrated.values()), ids);
  const cleared = await db.from("product_images").update({ storage_path: null })
    .eq("product_id", product.id).in("id", ids).like("url", "https://cdn.shopify.com/%");
  if (cleared.error) throw cleared.error;
  result.migrated = ids.length;
  return result;
}
