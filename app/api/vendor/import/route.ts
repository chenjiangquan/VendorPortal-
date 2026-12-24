import { createAdminClient } from "@/lib/supabase/admin";
import { requireVendorApi } from "@/lib/permissions";
import { productDraftSchema } from "@/lib/validators";
import { inferProductType } from "@/lib/product-type";

export async function POST(request: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const parsed = productDraftSchema.safeParse(await request.json());
  if (!parsed.success) return new Response("Invalid product", { status: 400 });
  const p = parsed.data,
    db = createAdminClient();
  if (
    !p.pending_images?.length ||
    p.pending_images.length > 12 ||
    p.pending_images.some(
      (i) =>
        new URL(i.url).protocol !== "https:" ||
        (i.storage_path &&
          (!i.storage_path.startsWith(ctx.vendor.id + "/pending/") ||
            i.url !== db.storage.from("product-images").getPublicUrl(i.storage_path).data.publicUrl)),
    )
  ) {
    return new Response("Invalid image", { status: 400 });
  }
  p.product_type = p.product_type || inferProductType(p.title, p.category);
  const { data, error } = await db.rpc("import_draft", { factory: ctx.vendor.id, doc: p });
  if (error)
    return new Response(error.message === "Duplicate SKU" ? "Duplicate SKU" : "Draft not saved", { status: 409 });
  return Response.json({ id: data });
}
