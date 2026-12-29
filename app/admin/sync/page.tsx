import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireRole } from "@/lib/auth";
import { Monitor } from "./Monitor";
export default async function Page() {
  await requireRole("admin");
  return (
    <DashboardShell role="admin" title="Shopify">
      <Monitor />
    </DashboardShell>
  );
}
