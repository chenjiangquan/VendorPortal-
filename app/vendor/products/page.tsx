import { DashboardShell } from "@/components/layout/DashboardShell";
import { VendorProductsHeader } from "@/components/products/VendorProductsHeader";
import { VendorProductsTable } from "@/components/products/VendorProductsTable";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function VendorProductsPage({ searchParams }: { searchParams: Promise<{ status?: string; sort?: string; direction?: string }> }) {
  const { vendor } = await requireVendor();
  const { status, sort, direction } = await searchParams;
  const activeStatus = status === "update_pending" || status === "delete_pending" ? "submitted" : status ?? "active";
  const safeSort = ["title", "created_at", "price", "stock", "status"].includes(sort ?? "") ? String(sort) : "created_at";
  const safeDirection = direction === "asc" ? "asc" : "desc";
  const supabase = await createClient();
  const reviewFilter = "status.eq.submitted,product_change_requests.not.is.null";
  const countOnly = { count: "exact", head: true } as const;
  const countRows = { count: "exact" } as const;
  let query = supabase.from("vendor_products").select("id,title,price,sku,category,vendor_paused,product_type,shopify_product_id,stock,status,created_at,has_variants,product_images(url),product_variants(price,stock),product_change_requests(request_type,status)",
    activeStatus === "draft" || activeStatus === "submitted" ? countRows : {}).eq("vendor_id", vendor.id)
    .order("position", { referencedTable: "product_images" }).limit(1, { referencedTable: "product_images" })
    .order(safeSort, { ascending: safeDirection === "asc" });
  if (activeStatus === "active" || activeStatus === "submitted") query = query.neq("status", "archived");
  // The embedded relation below only contains pending change requests.
  if (activeStatus === "submitted") query = query.or(reviewFilter);
  if (["draft", "approved", "rejected", "shopify_draft", "archived"].includes(activeStatus)) query = query.eq("status", activeStatus);
  const autosaves = createAdminClient().from("product_autosaves");
  const [result, drafts, manual, pending] = await Promise.all([
    query.eq("product_change_requests.status","pending"),
    autosaves.select("id,revision,created_at,thumbnail:snapshot->product_images->0->>url,title:snapshot->>title,sku:snapshot->>sku,category:snapshot->>category,price:snapshot->>price,stock:snapshot->>stock,has_variants:snapshot->has_variants,product_variants:snapshot->product_variants",
      activeStatus === "draft" ? countRows : countOnly).eq("vendor_id", vendor.id),
    activeStatus === "draft" ? null : supabase.from("vendor_products").select("id", countOnly)
      .eq("vendor_id", vendor.id).eq("status", "draft"),
    activeStatus === "submitted" ? null : supabase.from("vendor_products").select("id,product_change_requests()", countOnly)
      .eq("vendor_id", vendor.id).neq("status", "archived").eq("product_change_requests.status", "pending").or(reviewFilter)
  ]);
  const error = result.error ?? drafts.error ?? manual?.error ?? pending?.error;
  if (error) throw error;
  const counts = {
    draft: ((manual ?? result).count ?? 0) + (drafts.count ?? 0),
    submitted: (pending ?? result).count ?? 0
  };
  const products = [
    ...(result.data ?? []).map(product => ({
      ...product, thumbnail: product.product_images[0]?.url,
      stock: product.has_variants && product.product_variants.length
        ? product.product_variants.reduce((sum, variant) => sum + Number(variant.stock ?? 0), 0)
        : product.stock
    })),
    ...(drafts?.data ?? []).map(row => ({
      ...row, status: "draft", price: row.price ? Number(row.price) : null, stock: Number(row.stock)
    }))
  ];
  if (drafts.data?.length || safeSort === "stock") {
    const key = safeSort as "title" | "created_at" | "price" | "stock" | "status";
    products.sort((a,b) => (safeDirection === "asc" ? 1 : -1) *
      String(a[key] ?? "").localeCompare(String(b[key] ?? ""), undefined, { numeric: true }));
  }
  return (
    <DashboardShell role="vendor" title="Products" whiteBackground>
      <VendorProductsHeader vendor={vendor.id} counts={counts} activeStatus={activeStatus} sort={sort} direction={direction} />
      <VendorProductsTable products={products as any} status={activeStatus} sort={sort} direction={direction} />
    </DashboardShell>
  );
}
