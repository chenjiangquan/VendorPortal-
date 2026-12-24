import { DashboardShell } from "@/components/layout/DashboardShell";
import { DeleteVendorButton } from "@/components/admin/DeleteVendorButton";
import { VendorEditForm } from "@/components/admin/VendorEditForm";
import { VendorLogin } from "@/components/admin/VendorLogin";
import { createAdminClient } from "@/lib/supabase/admin";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function VendorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  const supabase = await createClient();
  const { data: vendor } = await supabase.from("vendors").select("*, vendor_products(*), vendor_orders(*)").eq("id", id).single();

  const userId = vendor?.user_id;
  const email = userId ? (await createAdminClient().auth.admin.getUserById(userId)).data.user?.email : null;
  async function reset() {
    "use server";
    await requireRole("admin");
    if (!userId || !email) return false;
    const admin = createAdminClient();
    const { data } = await admin.from("vendors").select("id").eq("id", id).eq("user_id", userId).single();
    if (!data || (await admin.auth.admin.getUserById(userId)).data.user?.email !== email) return false;
    const origin = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "https://vendors.directsourcehome.com";
    const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo: new URL("/reset-password", origin).href });
    return !error;
  }

  return (
    <DashboardShell role="admin" title={vendor?.company_name ?? "Vendor"}>
      <div className="rounded-lg border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{vendor?.company_name}</h2>
          <div className="flex items-center gap-3">
            <StatusBadge status={vendor?.status} />
            {vendor?.id && <DeleteVendorButton vendorId={vendor.id} vendorName={vendor.company_name} redirectToList />}
          </div>
        </div>
        <dl className="mt-4 grid gap-3 text-sm md:grid-cols-3">
          <div><dt className="text-slate-500">Contact</dt><dd>{vendor?.contact_name}</dd></div>
          <div><dt className="text-slate-500">Email</dt><dd>{vendor?.email}</dd></div>
          <div><dt className="text-slate-500">Shopify vendor</dt><dd>{vendor?.shopify_vendor_name}</dd></div>
          <div><dt className="text-slate-500">Commission</dt><dd>{vendor?.commission_rate}%</dd></div>
          <div><dt className="text-slate-500">City</dt><dd>{vendor?.city}</dd></div>
          <div><dt className="text-slate-500">Country</dt><dd>{vendor?.country}</dd></div>
        </dl>
        {email && <VendorLogin email={email} reset={reset} />}
      </div>
      {vendor?.id && <VendorEditForm vendor={vendor} />}
    </DashboardShell>
  );
}
