import { DashboardShell } from "@/components/layout/DashboardShell";
import { VendorOrdersTable } from "@/components/orders/VendorOrdersTable";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";

export default async function VendorOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { vendor } = await requireVendor();
  const supabase = await createClient();
  const open = (await searchParams).status === "open";
  const query = supabase
    .from("vendor_orders")
    .select(
      "id,shopify_order_name,customer_name,vendor_subtotal,currency,status,ordered_at,financial_status,fulfillment_status",
    )
    .eq("vendor_id", vendor.id)
    .order("ordered_at", { ascending: false });
  const { data } = await (open ? query.eq("status", "open") : query);
  return (
    <DashboardShell role="vendor" title="Orders" whiteBackground>
      <VendorOrdersTable
        open={open}
        orders={(data ?? []).map((order) => ({
          ...order,
          ordered_at: formatDate(order.ordered_at),
        }))}
      />
    </DashboardShell>
  );
}
