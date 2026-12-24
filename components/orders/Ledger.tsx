import { createAdminClient } from "@/lib/supabase/admin";
import { SettlementTable } from "./SettlementTable";

export async function Ledger({ vendor }: { vendor?: string }) {
  const db = createAdminClient();
  async function all(table: string, fields: string) {
    const rows = [];
    for (let start = 0; ; start += 500) {
      let query = db
        .from(table)
        .select(fields)
        .order("id")
        .range(start, start + 499);
      if (vendor) query = query.eq("vendor_id", vendor);
      const { data } = await query.throwOnError();
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  }
  try {
    const [rows, batches, vendors] = await Promise.all([
      all(
        "settlement_rows",
        "id,vendor_id,currency,shopify_order_name,ordered_at,vendor_subtotal,refund_amount,commission_amount,commission_rate,payout_amount,balance,eligible,eligible_at,finance_hold,financial_status,paid,processing,status",
      ),
      all("payouts", "id,vendor_id,currency,amount,created_at,paid_at,reference,payout_lines(order_id,amount)"),
      vendor
        ? Promise.resolve([])
        : db
            .from("vendors")
            .select("id,company_name")
            .order("company_name")
            .throwOnError()
            .then((r) => r.data),
    ]);
    return <SettlementTable rows={rows} batches={batches} vendors={vendors ?? []} vendor={vendor} />;
  } catch (error) {
    if ((error as { code?: string })?.code !== "PGRST205") return <p role="alert">Settlement data unavailable.</p>;
    const [orders, vendors] = await Promise.all([
      all(
        "vendor_orders",
        "id,vendor_id,currency,shopify_order_name,ordered_at,vendor_subtotal,commission_amount,payout_amount,financial_status,status",
      ),
      vendor
        ? []
        : db
            .from("vendors")
            .select("id,company_name")
            .order("company_name")
            .throwOnError()
            .then((r) => r.data),
    ]);
    return <SettlementTable rows={orders} batches={[]} vendors={vendors ?? []} vendor={vendor} legacy />;
  }
}
