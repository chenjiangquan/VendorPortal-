import Decimal from "decimal.js";

type Sale = {
  status: string;
  financial_status: string | null;
  vendor_subtotal: number | null;
  refund_amount?: number;
  commission_amount: number | null;
  payout_amount: number | null;
};

export function salesTotals(rows: Sale[], legacy = false) {
  let ordered = new Decimal(0),
    sales = new Decimal(0),
    commission = new Decimal(0),
    estimated = new Decimal(0),
    count = 0;
  for (const r of rows) {
    if (r.status === "cancelled" || r.financial_status === "VOIDED") continue;
    count++;
    ordered = ordered.plus(r.vendor_subtotal ?? 0).plus(r.refund_amount ?? 0);
    const payment = r.financial_status?.toUpperCase();
    if (payment !== "PAID" && (legacy || payment !== "PARTIALLY_REFUNDED")) continue;
    sales = sales.plus(r.vendor_subtotal ?? 0);
    commission = commission.plus(r.commission_amount ?? 0);
    estimated = estimated.plus(r.payout_amount ?? 0);
  }
  return {
    count,
    ordered: ordered.toNumber(),
    sales: sales.toNumber(),
    commission: commission.toNumber(),
    estimated: estimated.toNumber(),
  };
}

export function day(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function periodBounds(period: string, start: string, end: string, now = new Date()) {
  const y = now.getFullYear(),
    m = now.getMonth(),
    d = now.getDate();
  switch (period) {
    case "custom":
      return [start, end];
    case "month":
      return [day(new Date(y, m, 1)), day(now)];
    case "last":
      return [day(new Date(y, m - 1, 1)), day(new Date(y, m, 0))];
    case "7":
    case "30":
      return [day(new Date(y, m, d - Number(period) + 1)), day(now)];
    case "year":
      return [day(new Date(y, 0, 1)), day(now)];
    default:
      return ["", ""];
  }
}
