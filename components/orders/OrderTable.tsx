import { TranslatedText } from "@/components/ui/TranslatedText";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatCurrency, formatDate } from "@/lib/utils";

export function OrderTable({ orders, basePath }: { orders: any[]; basePath: string }) {
  if (!orders.length) {
    return <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center text-slate-500 shadow-sm"><TranslatedText translationKey="order.empty" fallback="No orders found." /></div>;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="bg-panel text-xs uppercase text-slate-500">
          <tr>
            <th className="px-4 py-3"><TranslatedText translationKey="order.order" fallback="Order" /></th>
            <th className="px-4 py-3"><TranslatedText translationKey="order.customer" fallback="Customer" /></th>
            <th className="px-4 py-3"><TranslatedText translationKey="order.subtotal" fallback="Subtotal" /></th>
            <th className="px-4 py-3"><TranslatedText translationKey="product.status" fallback="Status" /></th>
            <th className="px-4 py-3"><TranslatedText translationKey="order.ordered" fallback="Ordered" /></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {orders.map((order) => (
            <tr key={order.id} className="hover:bg-panel/70">
              <td className="px-4 py-3">
                <Link className="font-medium text-ink hover:underline" href={`${basePath}/${order.id}`}>
                  {order.shopify_order_name}
                </Link>
                {order.vendors?.company_name&&<div className="text-xs text-slate-600">{order.vendors.company_name}</div>}
              </td>
              <td className="px-4 py-3 text-slate-600">{order.customer_name}</td>
              <td className="px-4 py-3">{formatCurrency(order.vendor_subtotal, order.currency)}</td>
              <td className="px-4 py-3"><StatusBadge status={order.status} /><div className={order.financial_status==="PAID"?"mt-1 text-xs text-emerald-800":"mt-1 text-xs font-semibold text-amber-800"}>{order.financial_status || "PENDING"}</div></td>
              <td className="px-4 py-3 text-slate-500">{formatDate(order.ordered_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
