"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";

type Totals = {currency:string|null; orders:number; gross:number; commission:number; estimated:number; partial_refunds:number};
type Order = {id:string; shopify_order_name:string; currency:string|null; ordered_at:string|null;
  vendor_subtotal:number|null; commission_amount:number|null; payout_amount:number|null};

export function Finance({totals,orders,failed}:{totals:Totals[];orders:Order[];failed:boolean}) {
  const {t,language}=useI18n();
  const money=(amount:number|null,currency:string|null)=>amount==null||!currency?"–":
    new Intl.NumberFormat(language,{style:"currency",currency,currencyDisplay:"code"}).format(amount);
  if(failed) return <p role="alert" className="text-red-800">{t("portal.unavailable")}</p>;
  return <div className="space-y-6 pb-16">
    <header>
      <h2 className="text-2xl font-semibold">{t("finance.title")}</h2>
      <p className="mt-2 max-w-4xl text-sm leading-relaxed text-stone-600">{t("finance.note")}</p>
    </header>
    {totals.map(row=><section key={row.currency} className="rounded-lg border border-line bg-white">
      <dl className="grid grid-cols-1 gap-5 p-6 sm:grid-cols-2 xl:grid-cols-4">
        {[[t("finance.gross"),money(row.gross,row.currency)],[t("finance.paid"),row.orders],
          [t("finance.commission"),money(row.commission,row.currency)],[t("finance.estimated"),money(row.estimated,row.currency)]
        ].map(([label,value])=><div key={label}>
          <dt className="text-sm text-stone-600">{label}</dt>
          <dd className="mt-2 break-words text-xl font-semibold tabular-nums text-[#103f27]">{value}</dd>
        </div>)}
      </dl>
      {row.partial_refunds>0&&<p className="border-t border-line px-6 py-3 text-sm text-amber-900">{t("finance.partial")}: {row.partial_refunds}</p>}
    </section>)}
    <section className="overflow-hidden rounded-lg border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
        <h3 className="font-semibold">{t("finance.recent")}</h3>
        <Link href="/vendor/orders" className="text-sm font-medium text-emerald-800">{t("dashboard.viewOrders")}</Link>
      </div>
      {orders.length===0?<p className="p-8 text-center text-sm text-stone-500">{t("finance.empty")}</p>:
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead className="hidden bg-stone-50 text-stone-600 lg:table-header-group"><tr>
          {[t("order.order"),t("order.ordered"),t("order.subtotal"),t("finance.commission"),t("finance.estimated")].map(label=>
            <th className="px-5 py-3 font-medium first:text-left" key={label}>{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-line">
          {orders.map(order=><tr key={order.id} className="grid grid-cols-2 gap-3 px-5 py-4 lg:table-row">
            <td className="text-left lg:px-5 lg:py-4"><Link className="inline-flex items-center gap-1 font-medium text-emerald-800 hover:underline" href={"/vendor/orders/"+order.id}>
              {order.shopify_order_name}<ArrowUpRight size={14}/></Link></td>
            <td className="lg:px-5">{order.ordered_at?new Date(order.ordered_at).toLocaleDateString(language,{timeZone:"UTC"}):"–"}</td>
            {([[t("order.subtotal"),order.vendor_subtotal],[t("finance.commission"),order.commission_amount],
              [t("finance.estimated"),order.payout_amount]] as const).map(([label,amount])=>
              <td key={label} className="col-span-2 flex flex-wrap justify-between gap-1 whitespace-normal lg:table-cell lg:px-5">
                <span className="text-stone-600 lg:hidden">{label}</span>{money(amount,order.currency)}
              </td>)}
          </tr>)}
        </tbody>
      </table></div>}
    </section>
  </div>;
}
