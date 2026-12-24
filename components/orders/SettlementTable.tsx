"use client";

import Decimal from "decimal.js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Download, Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { download } from "@/lib/workbook";
import { Finance } from "@/app/vendor/finance/Finance";
import { day, periodBounds } from "@/lib/sales-totals";

const button = "rounded-md border border-line bg-white px-3 py-2 text-sm hover:bg-panel disabled:opacity-50";
export function SettlementTable({
  vendor,
  vendors,
  rows,
  batches,
  legacy = false,
}: {
  legacy?: boolean;
  vendor?: string;
  vendors: { id: string; company_name: string }[];
  rows: any[];
  batches: any[];
}) {
  const { language, t } = useI18n(),
    router = useRouter();
  const tr = (en: string, zh: string) => (language === "zh" ? zh : en);
  const [factory, setFactory] = useState(vendor || vendors[0]?.id);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [from, to] = periodBounds(period, start, end);
  const invalid = !!(from && to && from > to);
  const [tab, setTab] = useState(0);
  const orders = rows
    .filter((r) => r.vendor_id === factory)
    .sort((a, b) => Date.parse(b.ordered_at) - Date.parse(a.ordered_at));
  const currencies = orders.length ? [...new Set(orders.map((r) => r.currency || "GBP"))] : ["GBP"];
  const date = (s: string) => (s ? new Date(s).toLocaleString(language) : "-");
  async function run(body: object, label: string) {
    if (!confirm(label + "?")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw Error();
      toast.success(label);
      router.refresh();
    } catch {
      toast.error(
        tr(
          "Check eligibility, open batches and payment reference. Refresh and retry.",
          "请检查结算条件、未完成批次及流水号，刷新后重试。",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="my-6 space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        {!vendor && (
          <select className={button + " max-w-full"} value={factory} onChange={(e) => setFactory(e.target.value)}>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.company_name}
              </option>
            ))}
          </select>
        )}
        {[tr("Transactions", "交易明细"), tr("Payouts", "结算单")].slice(0, legacy ? 1 : 2).map((label, i) => (
          <button
            key={i}
            className={
              "border-b-2 px-3 py-2 font-semibold " +
              (tab === i ? "border-emerald-800 text-emerald-900" : "border-transparent text-slate-500")
            }
            onClick={() => setTab(i)}
          >
            {label}
          </button>
        ))}
        {!tab && (
          <>
            <select
              aria-label={tr("Order date", "下单时间")}
              className={button}
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              {[
                ["all", tr("All time", "全部时间")],
                ["7", tr("Last 7 days", "近 7 天")],
                ["30", tr("Last 30 days", "近 30 天")],
                ["month", tr("This month", "本月")],
                ["last", tr("Last month", "上月")],
                ["year", tr("This year", "今年")],
                ["custom", tr("Custom range", "自定义时间")],
              ].map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            {period === "custom" && (
              <>
                <input
                  aria-label={tr("From", "开始日期")}
                  type="date"
                  className={button}
                  value={start}
                  max={end}
                  onChange={(e) => setStart(e.target.value)}
                />
                <input
                  aria-label={tr("To", "结束日期")}
                  type="date"
                  className={button}
                  value={end}
                  min={start}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </>
            )}
            {invalid && (
              <span role="alert" className="text-red-700">
                {tr("Check date range", "请检查日期范围")}
              </span>
            )}
          </>
        )}
        <button title="Print / PDF" className={button} onClick={() => window.print()}>
          <Printer size={16} />
        </button>
      </div>
      {!tab && (from || to) && (
        <p className="text-slate-600">
          {from || "…"} – {to || "…"}
        </p>
      )}
      {tab || !invalid
        ? currencies.map((currency) => {
            const group = orders.filter((r) => (r.currency || "GBP") === currency);
            const available = group
              .filter((r) => r.eligible)
              .reduce((sum, r) => sum.plus(r.balance), new Decimal(0));
            const payments = batches.filter((b) => b.vendor_id === factory && b.currency === currency);
            const visible = group.filter((r) => {
              if (!from && !to) return true;
              if (!r.ordered_at) return false;
              const value = day(new Date(r.ordered_at));
              return (!from || value >= from) && (!to || value <= to);
            });
            const heads = [
              t("order.order"),
              t("order.ordered"),
              tr("Net goods", "商品净额"),
              tr("Refund", "退款"),
              t("finance.commission"),
              tr("Paid out", "已结算"),
              tr("Balance", "余额"),
              tr("Eligibility", "结算条件"),
            ];
            if (legacy)
              heads.splice(
                2,
                6,
                t("order.subtotal"),
                t("finance.commission"),
                t("finance.estimated"),
                t("product.status"),
              );
            const values = visible.map((r) =>
              legacy
                ? [
                    r.shopify_order_name,
                    date(r.ordered_at),
                    r.vendor_subtotal,
                    r.commission_amount,
                    r.payout_amount,
                    r.status === "cancelled" ? t("status.cancelled") : r.financial_status,
                  ]
                : [
                    r.shopify_order_name,
                    date(r.ordered_at),
                    r.vendor_subtotal,
                    r.refund_amount,
                    r.commission_amount,
                    r.paid,
                    r.balance,
                    r.finance_hold
                      ? tr("Review", "待核对")
                      : r.processing
                        ? tr("Processing", "结算中")
                        : r.status === "cancelled"
                          ? "Cancelled"
                          : r.eligible
                            ? tr("Eligible", "符合条件")
                            : r.eligible_at
                              ? date(r.eligible_at) + " · " + r.financial_status
                              : r.financial_status + " · " + tr("Awaiting delivery", "等待签收"),
                  ],
            );
            return (
              <div key={currency} className="overflow-hidden rounded-lg border border-line bg-white">
                {!tab && <Finance rows={visible} currency={currency} legacy={legacy} />}
                <div className="flex flex-wrap items-center gap-3 p-4">
                  {!legacy && (
                    <strong className="mr-auto text-lg text-emerald-900">
                      {tr("Available · all dates", "可结算 · 全部日期")} {currency} {available.toString()}
                    </strong>
                  )}
                  {!vendor && !legacy && (
                    <button
                      disabled={busy || available.lte(0) || payments.some((p) => !p.paid_at)}
                      className={button}
                      onClick={() =>
                        run(
                          { action: "create", vendor: factory, currency, expected: available.toString() },
                          tr("Create payout", "生成结算单") + " " + currency + " " + available,
                        )
                      }
                    >
                      {tr("Create payout", "生成结算单")}
                    </button>
                  )}
                  {!tab && (
                    <button
                      title="Excel"
                      className={button}
                      onClick={() => download("DSH-" + currency, [heads, ...values])}
                    >
                      <Download size={16} />
                    </button>
                  )}
                </div>
                {tab === 0 ? (
                  <div className="overflow-auto">
                    <table className="w-full whitespace-nowrap text-left tabular-nums">
                      <thead className="bg-panel">
                        <tr>
                          {heads.map((h) => (
                            <th className="p-3" key={h}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {visible.map((r, i) => (
                          <tr key={r.id} className="border-t border-line">
                            {values[i].map((v, j) => (
                              <td className="p-3" key={j}>
                                {j === 0 ? (
                                  <Link
                                    className="underline"
                                    href={(vendor ? "/vendor" : "/admin") + "/orders/" + r.id}
                                  >
                                    {v}
                                  </Link>
                                ) : (
                                  v
                                )}
                              </td>
                            ))}
                            {!vendor && !legacy && !r.eligible_at && r.status !== "cancelled" && (
                              <td>
                                <form
                                  className="flex gap-2"
                                  action={(f) =>
                                    run(
                                      {
                                        action: "delivery",
                                        id: r.id,
                                        at: new Date(String(f.get("date"))).toISOString(),
                                        proof: f.get("proof"),
                                      },
                                      tr("Verify all items delivered", "确认全部商品签收"),
                                    )
                                  }
                                >
                                  <input
                                    required
                                    name="date"
                                    aria-label="Delivered at"
                                    type="datetime-local"
                                    className={button}
                                  />
                                  <input
                                    name="proof"
                                    required
                                    minLength={4}
                                    placeholder={tr("Delivery proof reference", "签收凭证编号")}
                                    className={button}
                                  />
                                  <button disabled={busy} className={button}>
                                    {tr("Verify delivery", "确认签收")}
                                  </button>
                                </form>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : payments.length === 0 ? (
                  <p className="p-4">{tr("No payouts", "暂无结算单")}</p>
                ) : (
                  payments.map((b) => {
                    const lines = b.payout_lines.map((l: any) => [
                      group.find((r) => r.id === l.order_id)?.shopify_order_name || l.order_id,
                      l.amount,
                    ]);
                    return (
                      <div key={b.id} className="flex flex-wrap items-center gap-3 border-t border-line p-4">
                        <strong>
                          DSH-{b.id} · {currency} {b.amount}
                        </strong>
                        <span>{date(b.created_at)}</span>
                        <span>
                          {b.paid_at
                            ? tr("Paid", "已付款") + " " + date(b.paid_at) + " · " + b.reference
                            : tr("Processing", "结算中")}
                        </span>
                        <button
                          title="Excel"
                          className={button}
                          onClick={() =>
                            download("DSH-" + b.id, [[t("order.order"), currency], ...lines, ["Total", b.amount]])
                          }
                        >
                          <Download size={16} />
                        </button>
                        {!vendor && !b.paid_at && (
                          <>
                            <form
                              className="flex flex-wrap gap-2"
                              action={(f) =>
                                run(
                                  { action: "paid", id: b.id, reference: f.get("reference") },
                                  tr("Confirm bank transfer completed", "确认已线下转账") +
                                    " " +
                                    currency +
                                    " " +
                                    b.amount,
                                )
                              }
                            >
                              <input
                                name="reference"
                                placeholder={tr("Bank reference", "转账流水号")}
                                required
                                minLength={3}
                                className={button}
                              />
                              <button className={button} disabled={busy}>
                                {tr("Mark paid", "登记付款")}
                              </button>
                            </form>
                            <button
                              className={button}
                              disabled={busy}
                              onClick={() =>
                                run({ action: "void", id: b.id }, tr("Void unpaid batch", "撤销未付款批次"))
                              }
                            >
                              {tr("Void", "撤销")}
                            </button>
                          </>
                        )}
                        <details className="w-full">
                          <summary className="cursor-pointer">
                            {t("nav.orders")} ({lines.length})
                          </summary>
                          {lines.map(([name, amount]: [string, number]) => (
                            <p key={name}>
                              {name} · {currency} {amount}
                            </p>
                          ))}
                        </details>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })
        : null}
    </section>
  );
}
