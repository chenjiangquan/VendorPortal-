"use client";

import { Inbox, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useI18n } from "@/lib/i18n";
import { formatCurrency } from "@/lib/utils";

type Order = {
  id: string;
  shopify_order_name: string;
  customer_name: string | null;
  ordered_at: string;
  vendor_subtotal: number | string | null;
  currency: string;
  status: string;
  financial_status: string | null;
  fulfillment_status: string | null;
};

const translated: Record<string, string> = {
  PAID: "已付款",
  PENDING: "待付款",
  AUTHORIZED: "已授权",
  PARTIALLY_PAID: "部分付款",
  REFUNDED: "已退款",
  PARTIALLY_REFUNDED: "部分退款",
  VOIDED: "已作废",
  EXPIRED: "已过期",
  FULFILLED: "已发货",
  UNFULFILLED: "未发货",
  PARTIALLY_FULFILLED: "部分发货",
  ON_HOLD: "已暂停",
  IN_PROGRESS: "处理中",
  SCHEDULED: "已安排",
};

function OrderBadge({ value, zh }: { value: string | null; zh: boolean }) {
  if (!value) return <>—</>;
  const code = value.toUpperCase();
  const label = code.replaceAll("_", " ").toLowerCase();
  const colour = ["FULFILLED", "PAID"].includes(code)
    ? "bg-emerald-100 text-emerald-950"
    : ["PENDING", "UNFULFILLED", "PARTIALLY_FULFILLED", "PARTIALLY_PAID", "ON_HOLD"].includes(code)
      ? "bg-amber-100 text-amber-950"
      : "bg-neutral-100 text-neutral-700";
  return (
    <span className={"inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium " + colour}>
      <span className="size-2 rounded-full border border-current" />
      {(zh && translated[code]) || label[0].toUpperCase() + label.slice(1)}
    </span>
  );
}

export function VendorOrdersTable({ orders, open }: { orders: Order[]; open: boolean }) {
  const { language, t } = useI18n();
  const zh = language === "zh";
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const filtered = orders.filter(
    (order) =>
      !term ||
      [order.shopify_order_name, order.customer_name].some((value) => value?.toLowerCase().includes(term)),
  );
  const placeholder = zh ? "搜索订单号或客户姓名" : "Search by order number or customer";
  return (
    <div className="min-w-0 space-y-3">
      <nav className="flex flex-wrap gap-1 text-sm font-medium">
        {[false, true].map((isOpen) => (
          <Link
            key={String(isOpen)}
            href={isOpen ? "/vendor/orders?status=open" : "/vendor/orders"}
            aria-current={isOpen === open ? "page" : undefined}
            className="inline-flex min-h-8 items-center rounded-lg border border-line px-3 py-1 text-neutral-600 hover:bg-neutral-100 aria-[current=page]:bg-neutral-200 aria-[current=page]:text-neutral-950"
          >
            {t(isOpen ? "overview.open" : "product.filterAll")}
          </Link>
        ))}
      </nav>
      <label className="flex h-10 items-center gap-2 rounded-full border border-neutral-200 px-4 text-neutral-500 shadow-sm focus-within:border-neutral-500 focus-within:ring-1 focus-within:ring-neutral-500">
        <Search size={17} aria-hidden className="shrink-0" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm! text-neutral-900 outline-none placeholder:text-neutral-500"
        />
      </label>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[870px] border-separate border-spacing-0 whitespace-nowrap text-left text-sm text-neutral-900">
          <thead className="text-[13px] text-neutral-600 [&_th]:bg-neutral-100 [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium">
            <tr>
              <th className="rounded-l-lg">{t("order.order")}</th>
              <th>{t("order.ordered")}</th>
              <th>{t("order.customer")}</th>
              <th className="text-right">{t("order.subtotal")}</th>
              <th>{zh ? "付款状态" : "Payment status"}</th>
              <th>{zh ? "发货状态" : "Fulfilment status"}</th>
              <th className="rounded-r-lg">{t("product.status")}</th>
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-neutral-100 [&_td]:px-3 [&_td]:py-3">
            {filtered.map((order) => (
              <tr key={order.id} className="hover:bg-neutral-50">
                <td className="sticky left-0 bg-white">
                  <Link className="font-semibold hover:underline" href={"/vendor/orders/" + order.id}>
                    {order.shopify_order_name}
                  </Link>
                </td>
                <td>{order.ordered_at}</td>
                <td className="max-w-60 whitespace-normal break-words">{order.customer_name || "—"}</td>
                <td className="text-right tabular-nums">
                  {formatCurrency(order.vendor_subtotal, order.currency)}
                </td>
                <td>
                  <OrderBadge value={order.financial_status} zh={zh} />
                </td>
                <td>
                  <OrderBadge value={order.fulfillment_status} zh={zh} />
                </td>
                <td>
                  <StatusBadge status={order.status} className="rounded-md! px-2! font-medium!" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <div className="flex flex-col items-center gap-3 py-16 text-sm text-neutral-500">
          <Inbox size={32} strokeWidth={1.5} aria-hidden />
          {term ? (zh ? "没有匹配的订单" : "No matching orders") : t("order.empty")}
        </div>
      )}
    </div>
  );
}
