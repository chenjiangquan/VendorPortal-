import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { Ledger } from "@/components/orders/Ledger";

export default async function FinancePage() {
  const { vendor } = await requireVendor();
  return (
    <DashboardShell role="vendor" title="Finance">
      <Ledger vendor={vendor.id} />
    </DashboardShell>
  );
}
