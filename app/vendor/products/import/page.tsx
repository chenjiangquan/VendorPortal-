import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { ImportProducts } from "./ImportProducts";

export default async function Page() {
  const { vendor } = await requireVendor();
  return (
    <DashboardShell role="vendor" title="Import products">
      <ImportProducts vendor={vendor.id} />
    </DashboardShell>
  );
}
