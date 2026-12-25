import { createAdminClient } from "@/lib/supabase/admin";
import { Announcements } from "@/components/Announcements";
export async function VendorPosts({ vendor, compact = false }: { vendor: string; compact?: boolean }) {
  const { data, error } = await createAdminClient()
    .from("portal_announcements")
    .select("id,title,body,created_at")
    .is("withdrawn_at", null)
    .or("vendor_id.is.null,vendor_id.eq." + vendor)
    .order("created_at", { ascending: false })
    .limit(compact ? 3 : 1000);
  if (error) return compact ? null : <p role="alert">Announcements unavailable</p>;
  return <Announcements posts={data} compact={compact} />;
}
