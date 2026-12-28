import { DashboardShell } from "@/components/layout/DashboardShell";
import { ProductForm } from "@/components/products/ProductForm";
import { vendorMarkets } from "@/lib/vendor-markets";
import { requireVendor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

import { notFound } from "next/navigation";
import { z } from "zod";

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const { vendor } = await requireVendor();
  const markets = await vendorMarkets(vendor.id);
  const { draft } = await searchParams;
  if (!draft) return <DashboardShell role="vendor" title="Add Product"><ProductForm markets={markets} key="new" vendorId={vendor.id} /></DashboardShell>;
  if (!z.string().uuid().safeParse(draft).success) notFound();
  const { data, error } = await createAdminClient().from("product_autosaves")
    .select("revision,snapshot").eq("vendor_id", vendor.id).eq("id", draft).maybeSingle();
  if (error) throw error;
  if (!data) notFound();
  return <DashboardShell role="vendor" title="Add Product"><ProductForm markets={markets} key={draft} vendorId={vendor.id} product={data.snapshot} revision={data.revision} /></DashboardShell>;
}
