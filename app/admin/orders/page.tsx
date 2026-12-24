import { SyncOrdersButton } from "@/app/admin/orders/sync-orders-button";
import { Exceptions } from "./Exceptions";
import { HistorySync } from "./Assignment";
import Link from "next/link";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { OrderTable } from "@/components/orders/OrderTable";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string; q?: string }>;
}) {
  await requireRole("admin");
  const supabase = await createClient();
  const { status = "All", page, q } = await searchParams;
  let query = supabase
    .from("vendor_orders")
    .select("*, vendors(company_name)")
    .order("ordered_at", { ascending: false });
  if (status === "Paid") query = query.eq("financial_status", "PAID");
  if (status === "Cancelled") query = query.eq("status", "cancelled");
  if (status === "Refunded") query = query.in("financial_status", ["REFUNDED", "PARTIALLY_REFUNDED"]);
  if (status === "Unfulfilled")
    query = query.neq("status", "cancelled").neq("fulfillment_status", "FULFILLED");
  const center = status === "Assignments";
  const { data } = center || status === "Unmatched" ? { data: [] } : await query;
  const orders = data ?? [];
  return (
    <DashboardShell role="admin" title="Orders">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {["All", "Paid", "Unfulfilled", "Cancelled", "Refunded", "Unmatched", "Assignments"].map((s) => (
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
        {center && <HistorySync />}
      </div>
      <Exceptions
        center={center}
        page={Math.max(0, parseInt(page || "0") || 0)}
        search={center ? q?.trim().slice(0, 80) || "" : ""}
      />
      {!center && status !== "Unmatched" && <OrderTable orders={orders} basePath="/admin/orders" />}
    </DashboardShell>
  );
}
