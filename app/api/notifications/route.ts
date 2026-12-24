import { requireAdminApi, requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TranslationKey } from "@/lib/i18n";

export type PortalNotice = {
  id?: string;
  href: string;
  title: string;
  at: string;
  category: TranslationKey;
  status?: TranslationKey;
  reason?: string;
};

export async function GET(request: Request) {
  const admin = new URL(request.url).searchParams.get("role") === "admin";
  const ctx = admin ? await requireAdminApi() : await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const db = ctx.supabase;
  const root = admin ? "/admin" : "/vendor";
  const products = db.from("vendor_products").select("id,title,status,submitted_at,approved_at,rejected_at,shopify_created_at,rejection_reason");
  const changes = db.from("product_change_requests").select("id,product_id,request_type,status,admin_note,created_at,reviewed_at,vendor_products(title)");
  const orders = db.from("vendor_orders").select("id,shopify_order_name,created_at");
  const [p, c, o] = await Promise.all([
    (admin ? products.eq("status","submitted").is("shopify_product_gid",null)
      : products.eq("vendor_id",ctx.vendor.id).in("status",["approved","rejected","shopify_draft"]))
      .order(admin ? "submitted_at" : "updated_at",{ascending:false}).limit(30),
    (admin ? changes.eq("status","pending")
      : changes.eq("vendor_id",ctx.vendor.id).in("status",["approved","rejected"]))
      .order(admin ? "created_at" : "reviewed_at",{ascending:false}).limit(30),
    (admin ? orders : orders.eq("vendor_id",ctx.vendor.id)).order("created_at",{ascending:false}).limit(30)
  ]);
  if (p.error || c.error || o.error) return new Response(null,{status:503});
  const items: PortalNotice[] = [];
  if(admin){
    const {data}=await createAdminClient().from("order_exceptions").select("line_id,order_name,title,created_at").eq("resolved",false).order("created_at",{ascending:false}).limit(30);
    for(const issue of data??[])items.push({id:issue.line_id,href:"/admin/orders?status=Unmatched",title:"Unmatched · "+issue.order_name+" · "+issue.title,at:issue.created_at,category:"nav.orders"});
  }
  for (const row of p.data) {
    const rejected = row.status === "rejected";
    items.push({
      href: root + "/products/" + row.id, title: row.title, category: "nav.newProducts",
      at: admin ? row.submitted_at : rejected ? row.rejected_at : row.shopify_created_at || row.approved_at,
      status: admin ? "product.filterSubmitted" : rejected ? "product.filterRejected" : "product.filterApproved",
      reason: rejected ? row.rejection_reason : undefined
    });
  }
  for (const row of c.data) {
    const edit = row.request_type === "edit";
    items.push({
      href: admin ? "/admin/products/" + row.request_type + "-requests/" + row.id : "/vendor/products/" + row.product_id,
      title: row.vendor_products?.title || "", category: edit ? "nav.editRequests" : "nav.deleteRequests",
      at: admin ? row.created_at : row.reviewed_at,
      status: admin ? "product.filterSubmitted" : row.status === "rejected" ? "product.filterRejected" : "product.filterApproved",
      reason: row.status === "rejected" ? row.admin_note : undefined
    });
  }
  for (const row of o.data) {
    items.push({href: root + "/orders/" + row.id, title: row.shopify_order_name, at: row.created_at, category:"nav.orders"});
  }
  const latest = items.filter(item => item.at).sort((a,b) => Date.parse(b.at)-Date.parse(a.at)).slice(0,30);
  return Response.json({user:ctx.user.id, items:latest}, {headers:{"Cache-Control":"private, no-store"}});
}
