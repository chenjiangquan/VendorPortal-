import { availableCountries, enabledMarkets } from "@/lib/market-pricing";
import { vendorMarkets } from "@/lib/vendor-markets";
import type { VariantRow } from "@/components/products/VariantEditor";
import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { normaliseDescriptionData } from "@/lib/product-description";

const requestSchema = z.object({
  title: z.string().trim().min(3).max(255),
  stock: z.boolean(),
  images: z.boolean(),
  description: z.boolean().default(true),
  category: z.boolean().default(true),
  variants: z.boolean().default(true),
  prices: z.boolean().default(true),
  skus: z.boolean().default(false),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const { id } = await params;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.string().uuid().safeParse(id).success)
    return Response.json({ error: "Invalid product or title." }, { status: 400 });
  const { title, stock, images, description, category, variants, prices: copyPrices, skus } = parsed.data;
  const factory = ctx.vendor.id;
  const prices = copyPrices && !availableCountries.length;
  const markets = await vendorMarkets(factory);
  const db = createAdminClient();
  const { data } = await db
    .from("vendor_products")
    .select(`*,
      product_variants(option1_name,option1_value,option2_name,option2_value,option3_name,option3_value,sku,price,compare_at_price,stock),
      product_images(vendor_id,url,storage_path,position,alt_text)`)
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
          photos.push({ ...image, storage_path: "" });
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
  const content = normaliseDescriptionData(description ? data.description_data : null);
  const hasVariants = variants && data.has_variants;
  const snapshot = {
    title,
    overview: content.overview.join("\n") || (description ? data.description ?? "" : ""),
    details: content.details,
    ...(markets && copyPrices && data.market_pricing && (!data.has_variants || hasVariants) && {
      market_pricing: Object.fromEntries(Object.entries(data.market_pricing).filter(([code]) => enabledMarkets(markets).includes(code)))
    }),
    category: category ? data.category ?? "" : "",
    category_id: category ? data.category_id ?? "" : "",
    shopify_category_id: category ? data.shopify_category_id ?? "" : "",
    sku: skus ? data.sku ?? "" : "",
    price: prices ? String(data.price ?? "") : "",
    compare_at_price: prices ? String(data.compare_at_price ?? "") : "",
    stock: stock ? String(data.stock ?? 0) : "0",
    has_variants: hasVariants,
    options: hasVariants ? data.options : [],
    product_variants: hasVariants ? data.product_variants.map((row: VariantRow) => ({
      ...row, sku: skus ? row.sku : "", stock: stock ? row.stock : 0,
      price: prices ? row.price : null, compare_at_price: prices ? row.compare_at_price : null
    })) : [],
    product_images: photos.map(({ url, storage_path, position, alt_text }) => ({
      id: crypto.randomUUID(), action: "add", url, storage_path, position, alt_text
    }))
  };
  const { data: product, error } = await db.from("product_autosaves")
    .insert({ vendor_id: factory, revision: crypto.randomUUID(), snapshot }).select("id").single();
  if (error) {
    if (paths.length && error.code) await bucket.remove(paths);
    return Response.json(
      { error: "Could not duplicate product. Check your drafts before retrying." },
      { status: 409 },
    );
  }
  return Response.json({ id: product.id });
}
