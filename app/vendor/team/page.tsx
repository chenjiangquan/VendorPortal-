import { requireVendor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Team } from "./Team";
export default async function Page() {
  const { vendor } = await requireVendor();
  const { data, error } = await createAdminClient()
    .from("vendor_staff")
    .select("email,user_id,permissions,active")
    .eq("vendor_id", vendor.id)
    .order("created_at");
  return (
    <DashboardShell role="vendor" title="Team">
      {error ? <p role="alert">Team unavailable</p> : <Team members={data} />}
    </DashboardShell>
  );
}
