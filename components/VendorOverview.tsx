"use client";

import Link from "next/link";
import { ArrowRight, ChevronRight, ClipboardList, FilePenLine, Mail, Package, PackageOpen, Plus, ShoppingBag } from "lucide-react";
import { usePortalMessages } from "@/components/layout/LiveChatButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useI18n } from "@/lib/i18n";

type Product = {id:string; title:string; sku:string|null; status:string; product_images:{url:string}[]};

export function VendorOverview({products,total,open,drafts,rejected,failed,children,latest}:{
  latest:{id:string;shopify_order_name:string;ordered_at:string;currency:string;vendor_subtotal:number;financial_status:string;status:string}[];
  children:React.ReactNode;
  products:Product[]; total:number|null; open:number|null; drafts:number|null; rejected:number|null; failed:boolean;
}) {
  const {t,language}=useI18n();
  const {inbox}=usePortalMessages();
  const counts = [
    {icon:Package,label:t("overview.products"),value:total,href:"/vendor/products"},
    {icon:ShoppingBag,label:t("overview.open"),value:open,href:"/vendor/orders?status=open"},
    {icon:FilePenLine,label:t("product.filterDraft"),value:drafts,href:"/vendor/products?status=draft"},
    {icon:Mail,label:t("overview.unread"),value:inbox,href:"/vendor/messages"}
  ];
  const tasks = [
    {icon:ClipboardList,label:t("overview.rejected"),value:rejected,href:"/vendor/products?status=rejected"},
    counts[2], counts[1], counts[3]
  ];
  return <div className="space-y-6 pb-16 text-stone-900">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-2xl font-semibold">{t("overview.title")}</h2>
      <div className="flex flex-wrap gap-3 text-sm font-semibold">
        <Link href="/vendor/orders" className="rounded-md border border-stone-300 bg-white px-4 py-2.5 hover:bg-stone-50">{t("dashboard.viewOrders")}</Link>
        <Link href="/vendor/products/new" className="flex items-center gap-2 rounded-md bg-[#103f27] px-4 py-2.5 text-white hover:bg-emerald-950"><Plus size={18}/>{t("product.addProduct")}</Link>
      </div>
    </div>
    {failed&&<p role="alert" className="text-sm text-red-700">{t("portal.unavailable")}</p>}
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
      {counts.map(({icon:Icon,label,value,href})=><Link key={href} href={href} className="flex gap-3 bg-white p-4 hover:bg-stone-50 sm:p-6">
        <Icon className="mt-0.5 hidden shrink-0 text-[#103f27] sm:block" size={22}/>
        <div><p className="text-sm text-stone-600">{label}</p><p className="mt-1 text-3xl font-semibold tabular-nums">{value??"–"}</p></div>
      </Link>)}
    </section>
    {children}
    {!!latest.length&&<section className="divide-y divide-line rounded-lg border border-line bg-white px-5">
      <div className="flex items-center justify-between py-4">
        <h3 className="font-semibold">{language==="zh"?"最近订单":"Recent orders"}</h3>
        <Link className="text-sm text-emerald-900" href="/vendor/orders">{t("overview.all")}</Link>
      </div>
      {latest.map(o=><Link key={o.id} href={"/vendor/orders/"+o.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        <strong>{o.shopify_order_name}</strong>
        <span className="text-stone-500">{o.ordered_at?.slice(0,10)}</span>
        <StatusBadge status={o.status==="cancelled"?o.status:o.financial_status}/>
        <span className="ml-auto font-medium">{new Intl.NumberFormat(language,{style:"currency",currency:o.currency||"GBP"}).format(o.vendor_subtotal)}</span>
      </Link>)}
    </section>}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.85fr)_minmax(18rem,1fr)]">
      <section className="min-w-0 rounded-lg border border-line bg-white px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-5">
          <h3 className="text-lg font-semibold">{t("overview.recent")}</h3>
          <Link href="/vendor/products" className="flex items-center gap-1 text-sm font-medium text-[#103f27]">{t("overview.all")}<ArrowRight size={16}/></Link>
        </div>
        {!products.length&&!failed&&<Link href="/vendor/products/new" className="flex flex-col items-center gap-3 py-12 text-sm text-stone-500">
          <PackageOpen size={36} strokeWidth={1.4}/>{t("product.noProductsFound")}
          <span className="font-medium text-emerald-800">{t("product.addProduct")}</span></Link>}
        <div className="divide-y divide-line">
          {products.map(p=><Link key={p.id} href={"/vendor/products/"+p.id} className="flex items-center gap-3 py-4 hover:bg-stone-50">
            <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-md bg-stone-100 text-stone-400 sm:size-16">
              <Package size={22}/>
              {p.product_images[0]?.url&&<img src={p.product_images[0].url} alt="" className="absolute inset-0 size-full bg-white object-cover" onError={ev=>{ev.currentTarget.hidden=true;}}/>}
            </div>
            <div className="min-w-0 flex-1"><p className="line-clamp-2 break-words text-sm font-medium">{p.title}</p>
              {p.sku&&<p className="mt-1 truncate text-xs text-stone-500">{p.sku}</p>}</div>
            <StatusBadge className="max-w-[38%]" status={p.status}/>
          </Link>)}
        </div>
      </section>
      <section className="rounded-lg border border-line bg-white px-5">
        <h3 className="border-b border-line py-5 text-lg font-semibold">{t("overview.tasks")}</h3>
        <div className="divide-y divide-line">
          {tasks.map(({icon:Icon,label,value,href})=><Link key={href} href={href} className="flex items-center gap-3 py-5 text-sm hover:text-emerald-800">
            <Icon className="shrink-0" size={18}/>{label}
            <strong className={value?"ml-auto text-red-700":"ml-auto text-stone-500"}>{value??"–"}</strong><ChevronRight size={16} className="shrink-0 text-stone-400"/>
          </Link>)}
        </div>
      </section>
    </div>
  </div>;
}
