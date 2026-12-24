import { DashboardShell } from "@/components/layout/DashboardShell";
import { OrderTable } from "@/components/orders/OrderTable";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { TranslatedText } from "@/components/ui/TranslatedText";

export default async function VendorOrdersPage({searchParams}:{searchParams:Promise<{status?:string}>}) {
  const { vendor } = await requireVendor();
  const supabase = await createClient();
  const open = (await searchParams).status === "open";
  const query = supabase.from("vendor_orders").select("id,shopify_order_name,customer_name,vendor_subtotal,currency,status,ordered_at,financial_status,fulfillment_status").eq("vendor_id", vendor.id).order("ordered_at", { ascending: false });
  const { data } = await (open ? query.eq("status","open") : query);
  const orders = data ?? [];
  return <DashboardShell role="vendor" title="Orders">
    {open && <div className="mb-4 flex items-center gap-4 text-sm">
      <TranslatedText translationKey="overview.open" fallback="Open orders"/>
      <Link className="text-emerald-800 underline" href="/vendor/orders"><TranslatedText translationKey="overview.all" fallback="View all"/></Link>
    </div>}
    <OrderTable orders={orders} basePath="/vendor/orders" />
  </DashboardShell>;
}
