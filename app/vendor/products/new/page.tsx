import { DashboardShell } from "@/components/layout/DashboardShell";
import { ProductForm } from "@/components/products/ProductForm";
import { requireVendor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function NewProductPage() {
  const { vendor } = await requireVendor();
  const { data, error } = await createAdminClient().from("product_autosaves")
    .select("revision,snapshot").eq("vendor_id", vendor.id).maybeSingle();
  if (error) throw error;
  return <DashboardShell role="vendor" title="Add Product"><ProductForm vendorId={vendor.id} product={data?.snapshot} revision={data?.revision} /></DashboardShell>;
}
