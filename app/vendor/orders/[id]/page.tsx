import { DashboardShell } from "@/components/layout/DashboardShell";
import { OrderDetail } from "@/components/orders/OrderDetail";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function VendorOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { vendor } = await requireVendor();
  const { id } = await params;
  const supabase = await createClient();
  const { data: order } = await supabase.from("vendor_orders").select("*, vendor_order_items(*)").eq("id", id).eq("vendor_id", vendor.id).single();
  return <DashboardShell role="vendor" title={order?.shopify_order_name ?? "Order"}><OrderDetail order={order} /></DashboardShell>;
}
