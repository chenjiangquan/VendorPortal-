import { availableCountries } from "@/lib/market-pricing";
import { marketError } from "@/lib/vendor-markets";
import { NextResponse } from "next/server";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { inferProductType } from "@/lib/product-type";
import { productDraftSchema } from "@/lib/validators";

export async function POST(request: Request) {
  try {
    const ctx = await requireVendorApi();
    if ("error" in ctx) return ctx.error;
    const body = await request.json().catch(() => ({}));
    const parsed = productDraftSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Product data is invalid." }, { status: 400 });
    const issue = await marketError(ctx.vendor.id, parsed.data, !!availableCountries.length);
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
    const { variants, pending_images, ...productInput } = parsed.data;
    productInput.product_type = productInput.product_type || inferProductType(productInput.title, productInput.category);

    const { data: product, error } = await createAdminClient().rpc(productInput.market_pricing ? "create_market_draft" : "create_vendor_draft", {
      factory: ctx.vendor.id,
      actor: ctx.profile.id,
      revision_id: body.revision ?? null,
      draft: productInput,
      variants: variants ?? [],
      photos: pending_images ?? []
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ product });
  } catch (error) {
    console.error("Vendor product create failed", error);
    return NextResponse.json({ error: "Could not save product.", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
