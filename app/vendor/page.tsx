import { DashboardShell } from "@/components/layout/DashboardShell";
import { VendorOverview } from "@/components/VendorOverview";
import { requireVendor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import {Suspense} from "react";
import {SalesPanel} from "@/components/SalesPanel";
import {VendorPosts} from "@/components/VendorPosts";

export default async function VendorPage({searchParams}:{searchParams:Promise<{days?:string}>}) {
  const { vendor } = await requireVendor();
  const db = await createClient();
  const products = () => db.from("vendor_products").select("id", {count:"exact", head:true}).eq("vendor_id",vendor.id);
  const [recent, orders, drafts, rejected, latest] = await Promise.all([
    db.from("vendor_products").select("id,title,sku,status,product_images(url)", {count:"exact"})
      .eq("vendor_id",vendor.id).neq("status","archived").order("updated_at",{ascending:false})
      .order("position",{referencedTable:"product_images"}).limit(1,{referencedTable:"product_images"}).limit(5),
    db.from("vendor_orders").select("id",{count:"exact", head:true}).eq("vendor_id",vendor.id).eq("status","open"),
    products().eq("status","draft"),
    products().eq("status","rejected"),
    db.from("vendor_orders").select("id,shopify_order_name,ordered_at,currency,vendor_subtotal,financial_status,status").eq("vendor_id",vendor.id).order("ordered_at",{ascending:false}).limit(5)
  ]);
  return (
    <DashboardShell role="vendor" title={vendor.company_name}>
      <VendorOverview latest={latest.data??[]} products={recent.data ?? []} total={recent.count} open={orders.count}
        drafts={drafts.count} rejected={rejected.count} failed={Boolean(recent.error||orders.error||drafts.error||rejected.error)}>
        <Suspense fallback={<div className="h-44 animate-pulse rounded-lg bg-white"/>}>
          <SalesPanel vendor={vendor.id} period={(await searchParams).days}/>
          <VendorPosts vendor={vendor.id} compact/>
        </Suspense>
      </VendorOverview>
    </DashboardShell>
  );
}
