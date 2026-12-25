"use client";
import { useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

type Report = {
  currency: string;
  today: number;
  month: number;
  lifetime: number;
  available: number;
  daily: { day: string; value: number; orders: number }[] | null;
  top: { title: string; units: number; value: number }[] | null;
};

export function SalesReport({
  reports,
  days,
  staff,
  failed,
}: {
  reports: Report[];
  days: number;
  staff: boolean;
  failed: boolean;
}) {
  const { language, t } = useI18n(),
    zh = language === "zh";
  const [code, setCode] = useState("");
  const current = reports.find((r) => r.currency === code) ?? reports[0];
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London" }).format(new Date());
  const points = Array.from({ length: days }, (_, i) => {
    const day = new Date(Date.parse(today) - (days - i - 1) * 86400000).toISOString().slice(0, 10);
    return current?.daily?.find((d) => d.day === day) ?? { day, orders: 0, value: 0 };
  });
  const max = Math.max(1, ...points.map((d) => Math.abs(d.value)));
  const money = new Intl.NumberFormat(language, { style: "currency", currency: current?.currency || "GBP" })
    .format;
  const [hover, setHover] = useState<number | null>(null);
  const selected = hover === null ? null : points[hover];
  return (
    <section className="min-w-0 rounded-lg border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("nav.sales")}</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {reports.length > 1 && (
            <select value={current.currency} aria-label="Currency" onChange={(e) => setCode(e.target.value)}>
              {reports.map((r) => (
                <option key={r.currency}>{r.currency}</option>
              ))}
            </select>
          )}
          {[7, 30, 90].map((n) => (
            <Link
              key={n}
              scroll={false}
              href={(staff ? "/staff?tab=sales&" : "/vendor?") + "days=" + n}
              aria-current={n === days ? "page" : undefined}
              className={
                "rounded-md px-3 py-1.5 " +
                (n === days ? "bg-[#103f27] text-white" : "bg-panel hover:bg-stone-100")
              }
            >
              {n}
              {zh ? " 天" : " days"}
            </Link>
          ))}
        </div>
      </div>
      {failed ? (
        <p role="alert" className="mt-4 text-red-700">
          {t("portal.unavailable")}
        </p>
      ) : !current ? (
        <p className="py-8 text-center text-stone-500">{zh ? "暂无已收款订单" : "No paid orders yet"}</p>
      ) : (
        <>
          <dl className="my-5 grid grid-cols-2 gap-4 border-b border-line pb-5 lg:grid-cols-4">
            {[
              [zh ? "今日销售额" : "Today", current.today],
              [zh ? "本月销售额" : "Month to date", current.month],
              [zh ? "可结算余额" : "Available for payout", current.available],
              [zh ? "累计销售额" : "Lifetime sales", current.lifetime],
            ].map(([label, num]) => (
              <div key={label}>
                <dt className="text-sm text-stone-600">{label}</dt>
                <dd className="mt-1 break-words text-xl font-semibold tabular-nums">{money(Number(num))}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {selected ? selected.day : zh ? "销售净额" : "Net sales"} ·{" "}
                {money(selected?.value ?? points.reduce((s, p) => s + p.value, 0))} ·{" "}
                {selected?.orders ?? points.reduce((s, p) => s + p.orders, 0)} {zh ? "单" : "orders"}
              </p>
              <div
                className="mt-4 flex h-36 items-end gap-px border-b border-line bg-[linear-gradient(#edf0ee_1px,transparent_1px)] bg-[length:100%_33.33%]"
                onMouseLeave={() => setHover(null)}
              >
                {points.map((p, i) => (
                  <button
                    key={p.day}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    onMouseEnter={() => setHover(i)}
                    onClick={() => setHover(i)}
                    aria-label={p.day + " " + money(p.value)}
                    className="flex h-full min-w-0 flex-1 items-end justify-center hover:bg-emerald-50"
                  >
                    <span
                      className={
                        "w-full max-w-10 rounded-t-sm " +
                        (p.value < 0 ? "bg-red-600" : hover === i ? "bg-emerald-900" : "bg-emerald-700")
                      }
                      style={{ height: (Math.abs(p.value) / max) * 100 + "%" }}
                    />
                  </button>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-stone-500">
                <span>{points[0].day}</span>
                <span>{today}</span>
              </div>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">
                {zh ? "畅销商品 · 销售额前 5" : "Top 5 products by sales"}
              </h3>
              {current.top?.map((p, i) => (
                <div key={i} className="flex items-center gap-3 border-b border-line py-2 text-sm">
                  <span className="text-stone-500">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate" title={p.title}>
                    {p.title}
                  </span>
                  <span className="text-xs text-stone-500">× {p.units}</span>
                  <strong>{money(p.value)}</strong>
                </div>
              )) ?? (
                <p className="text-sm text-stone-500">{zh ? "此期间暂无销售" : "No sales in this period"}</p>
              )}
            </div>
          </div>
          <p className="mt-4 text-xs text-stone-500">
            {zh
              ? "按伦敦时间统计已付款订单，扣除商品退款。日期选择仅影响趋势和排名。"
              : "Paid sales after item refunds · London time · Date range applies to trend and ranking."}
          </p>
        </>
      )}
    </section>
  );
}
