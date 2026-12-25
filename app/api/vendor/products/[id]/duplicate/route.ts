import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

const requestSchema = z.object({
  title: z.string().trim().min(3).max(255),
  stock: z.boolean(),
  images: z.boolean(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const { id } = await params;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success)
    return Response.json({ error: "Invalid product or title." }, { status: 400 });
  const { title, stock, images } = parsed.data;
  const factory = ctx.vendor.id;
  const db = createAdminClient();
  const { data } = await db
    .from("vendor_products")
    .select("id,product_images(vendor_id,url,storage_path,position,alt_text)")
    .eq("vendor_id", factory)
    .eq("id", id)
    .single();
  if (!data) return Response.json({ error: "Product unavailable." }, { status: 404 });
  const bucket = db.storage.from("product-images");
  const paths: string[] = [];
  const photos = [];
  try {
    if (images)
      for (const image of data.product_images) {
        const path = image.storage_path;
        if (image.vendor_id !== factory) throw Error();
        if (!path || image.url.startsWith("https://cdn.shopify.com/")) {
          const url = new URL(image.url);
          if (url.protocol !== "https:" || url.hostname.endsWith(".supabase.co")) throw Error();
          photos.push({ ...image, storage_path: null });
          continue;
        }
        if (!path.startsWith(factory + "/") || path.includes("..") || !/[.](jpe?g|png|webp)$/i.test(path))
          throw Error();
        const copy = factory + "/pending/" + crypto.randomUUID() + "." + path.split(".").pop();
        const { error } = await bucket.copy(path, copy);
        if (error) throw Error();
        paths.push(copy);
        photos.push({ ...image, url: bucket.getPublicUrl(copy).data.publicUrl, storage_path: copy });
      }
  } catch {
    if (paths.length) await bucket.remove(paths);
    return Response.json({ error: "Image copy failed. Try duplicating without images." }, { status: 409 });
  }
  const { data: product, error } = await db.rpc("duplicate_product", {
    factory,
    source_id: id,
    new_title: title,
    keep_stock: stock,
    photos,
  });
  if (error) {
    if (paths.length && error.code) await bucket.remove(paths);
    return Response.json(
      { error: "Could not duplicate product. Check your drafts before retrying." },
      { status: 409 },
    );
  }
  return Response.json({ id: product });
}
