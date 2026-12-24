import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireRole } from "@/lib/auth";
import { Ledger } from "@/components/orders/Ledger";

export default async function Page() {
  await requireRole("admin");
  return (
    <DashboardShell role="admin" title="Finance">
      <Ledger />
    </DashboardShell>
  );
}
