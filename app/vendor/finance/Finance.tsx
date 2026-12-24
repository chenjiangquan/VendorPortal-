"use client";

import { useI18n } from "@/lib/i18n";
import { salesTotals } from "@/lib/sales-totals";

export function Finance({
  rows,
  currency,
  legacy,
}: {
  rows: Parameters<typeof salesTotals>[0];
  currency: string;
  legacy: boolean;
}) {
  const { t, language } = useI18n();
  const tr = (en: string, zh: string) => (language === "zh" ? zh : en);
  const sums = salesTotals(rows, legacy);
  const format = new Intl.NumberFormat(language, { style: "currency", currency });
  const stats = [
    [tr("Total order value", "总订单额"), format.format(sums.ordered)],
    [legacy ? tr("Paid sales", "已付款销售额") : t("finance.gross"), format.format(sums.sales)],
    [tr("Orders", "订单数"), String(sums.count)],
    [t("finance.commission"), format.format(sums.commission)],
    [t("finance.estimated"), format.format(sums.estimated)],
  ];
  return (
    <div className="border-b border-line p-5">
      <h2 className="mb-4 font-semibold text-emerald-900">
        {t("finance.title")} · {currency}
      </h2>
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-[#103f27]">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-slate-600">
        {tr(
          "Order value includes unpaid orders, before refunds, excluding cancellations.",
          "总订单额含未付款订单，按退款前商品金额统计，不含已取消订单。",
        )}{" "}
        {legacy
          ? tr(
              "Sales use recorded paid subtotals only. Partial refunds are excluded.",
              "销售额按已记录的已付款商品小计统计，暂不含部分退款订单。",
            )
          : tr(
              "Net sales include paid orders after item refunds. Estimates are not bank payments.",
              "销售净额按已收款商品金额扣除商品退款计算。预计收入不代表实际到账。",
            )}
      </p>
    </div>
  );
}
