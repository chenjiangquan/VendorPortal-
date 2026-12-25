import { requireVendor } from "@/lib/auth";
import { VendorPosts } from "@/components/VendorPosts";
import { DashboardShell } from "@/components/layout/DashboardShell";
export default async function Page() {
  const { vendor } = await requireVendor();
  return (
    <DashboardShell role="vendor" title="Announcements">
      <VendorPosts vendor={vendor.id} />
    </DashboardShell>
  );
}
