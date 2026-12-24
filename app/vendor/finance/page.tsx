import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Finance } from "./Finance";
import { Ledger } from "@/components/orders/Ledger";

export default async function FinancePage() {
  const {vendor}=await requireVendor();
  const db=await createClient();
  const [summary, recent]=await Promise.all([
    db.from("vendor_finance").select("currency,orders,gross,commission,estimated,partial_refunds")
      .eq("vendor_id",vendor.id).order("currency"),
    db.from("vendor_orders").select("id,shopify_order_name,currency,ordered_at,vendor_subtotal,commission_amount,payout_amount")
      .eq("vendor_id",vendor.id).neq("status","cancelled").ilike("financial_status","paid")
      .order("ordered_at",{ascending:false}).limit(10)
  ]);
  return <DashboardShell role="vendor" title="Finance">
    <Finance totals={summary.data??[]} orders={recent.data??[]} failed={Boolean(summary.error||recent.error)}/>
    <Ledger vendor={vendor.id}/>
  </DashboardShell>;
}
