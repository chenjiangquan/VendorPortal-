import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Announcements } from "@/components/Announcements";
export default async function Page() {
  await requireRole("admin");
  const db = createAdminClient();
  const [posts, vendors] = await Promise.all([
    db.from("portal_announcements").select("*").order("created_at", { ascending: false }).throwOnError(),
    db.from("vendors").select("id,company_name").order("company_name").throwOnError(),
  ]);
  return (
    <DashboardShell role="admin" title="Announcements">
      <Announcements posts={posts.data} vendors={vendors.data} />
    </DashboardShell>
  );
}
