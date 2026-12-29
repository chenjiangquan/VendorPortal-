import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { Inventory } from "./Inventory";

export default async function Page() {
  await requireVendor();
  return (
    <DashboardShell role="vendor" title="Inventory" whiteBackground>
      <Inventory />
    </DashboardShell>
  );
}
