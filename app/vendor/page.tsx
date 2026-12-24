import { DashboardShell } from "@/components/layout/DashboardShell";
import { VendorOverview } from "@/components/VendorOverview";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function VendorPage() {
  const { vendor } = await requireVendor();
  const db = await createClient();
  const products = () => db.from("vendor_products").select("id", {count:"exact", head:true}).eq("vendor_id",vendor.id);
  const [recent, orders, drafts, rejected] = await Promise.all([
    db.from("vendor_products").select("id,title,sku,status,product_images(url)", {count:"exact"})
      .eq("vendor_id",vendor.id).neq("status","archived").order("updated_at",{ascending:false})
      .order("position",{referencedTable:"product_images"}).limit(1,{referencedTable:"product_images"}).limit(5),
    db.from("vendor_orders").select("id",{count:"exact", head:true}).eq("vendor_id",vendor.id).eq("status","open"),
    products().eq("status","draft"),
    products().eq("status","rejected")
  ]);
  return (
    <DashboardShell role="vendor" title={vendor.company_name}>
      <VendorOverview products={recent.data ?? []} total={recent.count} open={orders.count}
        drafts={drafts.count} rejected={rejected.count} failed={Boolean(recent.error||orders.error||drafts.error||rejected.error)} />
    </DashboardShell>
  );
}
