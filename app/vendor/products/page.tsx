import { DashboardShell } from "@/components/layout/DashboardShell";
import { VendorProductsHeader } from "@/components/products/VendorProductsHeader";
import { VendorProductsTable } from "@/components/products/VendorProductsTable";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function VendorProductsPage({ searchParams }: { searchParams: Promise<{ status?: string; sort?: string; direction?: string }> }) {
  const { vendor } = await requireVendor();
  const { status, sort, direction } = await searchParams;
  const activeStatus = status === "update_pending" || status === "delete_pending" ? "submitted" : status ?? "active";
  const safeSort = ["title", "created_at", "price", "stock", "status"].includes(sort ?? "") ? String(sort) : "created_at";
  const safeDirection = direction === "asc" ? "asc" : "desc";
  const supabase = await createClient();
  let query = supabase.from("vendor_products").select("id,title,price,sku,category,product_type,shopify_product_id,stock,status,created_at,has_variants,product_variants(price),product_change_requests(request_type,status)").eq("vendor_id", vendor.id).order(safeSort, { ascending: safeDirection === "asc" });
  if (activeStatus === "active" || activeStatus === "submitted") query = query.neq("status", "archived");
  // The embedded relation below only contains pending change requests.
  if (activeStatus === "submitted") query = query.or("status.eq.submitted,product_change_requests.not.is.null");
  if (["draft", "approved", "rejected", "shopify_draft", "archived"].includes(activeStatus)) query = query.eq("status", activeStatus);
  const { data } = await query.eq("product_change_requests.status","pending");
  const products = data ?? [];
  return (
    <DashboardShell role="vendor" title="Products">
      <VendorProductsHeader vendor={vendor.id} activeStatus={activeStatus} sort={sort} direction={direction} />
      <VendorProductsTable products={products as any} status={activeStatus} sort={sort} direction={direction} />
    </DashboardShell>
  );
}
