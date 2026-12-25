import { NextResponse } from "next/server";
import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

import { removeUnusedPhotos } from "@/lib/remove-unused-photos";

export async function POST(request: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const adminSupabase = createAdminClient();

  const parsed = z.object({
    productIds: z.array(z.string().uuid()),
    draftIds: z.array(z.string().uuid()).default([]),
    revisions: z.array(z.string().uuid()).default([])
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success || !(parsed.data.productIds.length || parsed.data.revisions.length || parsed.data.draftIds.length))
    return NextResponse.json({ error: "Select at least one product." }, { status: 400 });
  const { productIds, revisions, draftIds } = parsed.data;

  const { data: products, error } = productIds.length ? await ctx.supabase
    .from("vendor_products")
    .select("id,title,status,vendor_id")
    .eq("vendor_id", ctx.vendor.id)
    .in("id", productIds) : { data: [], error: null };
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  let archivedCount = 0;
  let requestCount = 0;
  const failedItems: { id: string; title?: string; error: string }[] = [];
  let deletedDrafts = 0;
  const paths = new Set<string>();
  function collect(path: unknown) {
    if (typeof path === "string" && path.startsWith(ctx.vendor.id + "/") && !path.includes("..") && !/[\\%?#]/.test(path)) paths.add(path);
  }
  if (revisions.length) {
    const removed = await adminSupabase.from("product_autosaves").delete()
      .eq("vendor_id", ctx.vendor.id).in("revision", revisions).select("revision,snapshot");
    if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 400 });
    const deleted = new Set(removed.data.map(row => row.revision));
    deletedDrafts = deleted.size;
    for (const row of removed.data) for (const photo of row.snapshot.product_images ?? []) collect(photo.storage_path);
    for (const id of revisions) {
      if (!deleted.has(id)) failedItems.push({ id, error: "Draft changed or no longer exists." });
    }
  }

  for (const id of draftIds) {
    const photos = await adminSupabase.from("product_images").select("storage_path")
      .eq("vendor_id", ctx.vendor.id).eq("product_id", id);
    if (photos.error) {
      failedItems.push({ id, error: photos.error.message });
      continue;
    }
    const removed = await adminSupabase.from("vendor_products").delete()
      .eq("vendor_id", ctx.vendor.id).eq("id", id).eq("status", "draft").select("id").maybeSingle();
    if (!removed.data) {
      failedItems.push({ id, error: removed.error?.message ?? "Draft changed or no longer exists." });
      continue;
    }
    deletedDrafts++;
    photos.data.forEach(photo => collect(photo.storage_path));
  }

  let cleanupFailed = false;
  try {
    await removeUnusedPhotos(adminSupabase, ctx.vendor.id, paths);
  } catch (error) {
    cleanupFailed = true;
    console.error("Draft photo cleanup failed", error);
  }

  for (const product of products ?? []) {
    try {
      if (["approved", "shopify_draft"].includes(product.status)) {
        const { data: existing } = await ctx.supabase
          .from("product_change_requests")
          .select("id")
          .eq("product_id", product.id)
          .eq("vendor_id", ctx.vendor.id)
          .eq("request_type", "delete")
          .eq("status", "pending")
          .maybeSingle();
        if (existing) continue;
        const { error: requestError } = await adminSupabase.from("product_change_requests").insert({
          product_id: product.id,
          vendor_id: ctx.vendor.id,
          request_type: "delete",
          proposed_data: { snapshot: product },
          reason: null
        });
        if (requestError) throw requestError;
        requestCount += 1;
        continue;
      }

      if (product.status === "archived") continue;
      if (product.status === "draft") throw Error("Reload before permanently deleting drafts.");
      const { error: archiveError } = await adminSupabase
        .from("vendor_products")
        .update({ status: "archived", updated_at: new Date().toISOString() })
        .eq("id", product.id)
        .eq("status", product.status)
        .eq("vendor_id", ctx.vendor.id);
      if (archiveError) throw archiveError;
      archivedCount += 1;
    } catch (error) {
      failedItems.push({ id: product.id, title: product.title, error: error instanceof Error ? error.message : "Bulk delete failed." });
    }
  }

  await adminSupabase.from("activity_logs").insert({
    user_id: ctx.profile.id,
    vendor_id: ctx.vendor.id,
    action: "vendor_products_bulk_delete_requested",
    entity_type: "vendor_products",
    metadata: { product_ids: productIds, draftIds, deletedDrafts, cleanupFailed, archivedCount, requestCount, failedItems }
  });

  return NextResponse.json({
    cleanupFailed,
    deletedDrafts,
    archivedCount,
    requestCount,
    failedCount: failedItems.length,
    failedItems,
    message: `${deletedDrafts} drafts deleted. ${archivedCount} products archived. ${requestCount} delete requests submitted.`
  });
}
