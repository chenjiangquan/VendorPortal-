import { SyncOrdersButton } from "@/app/admin/orders/sync-orders-button";
import { Exceptions } from "./Exceptions";
import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { OrderTable } from "@/components/orders/OrderTable";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireRole("admin");
  const supabase = await createClient();
  const status = (await searchParams).status || "All";
  let query = supabase
    .from("vendor_orders")
    .select("*, vendors(company_name)")
    .order("ordered_at", { ascending: false });
  if (status === "Paid") query = query.eq("financial_status", "PAID");
  if (status === "Cancelled") query = query.eq("status", "cancelled");
  if (status === "Refunded") query = query.in("financial_status", ["REFUNDED", "PARTIALLY_REFUNDED"]);
  if (status === "Unfulfilled") query = query.neq("status", "cancelled").neq("fulfillment_status", "FULFILLED");
  const { data } = await query;
  const orders = data ?? [];
  return (
    <DashboardShell role="admin" title="Orders">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {["All", "Paid", "Unfulfilled", "Cancelled", "Refunded", "Unmatched"].map((s) => (
          <Link
            key={s}
            href={"/admin/orders?status=" + s}
            className={
              "rounded-lg px-3 py-2 text-sm font-medium " +
              (s === status ? "bg-ink text-white" : "border border-line bg-white")
            }
          >
            {s}
          </Link>
        ))}
        <SyncOrdersButton />
      </div>
      <Exceptions />
      {status !== "Unmatched" && <OrderTable orders={orders} basePath="/admin/orders" />}
    </DashboardShell>
  );
}
