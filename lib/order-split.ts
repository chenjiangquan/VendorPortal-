import Decimal from "decimal.js";

type Vendor = { id: string; shopify_vendor_name: string; commission_rate: number };
type Line = {
  id: string;
  title: string;
  sku: string;
  vendor: string;
  quantity: number;
  currentQuantity: number;
  originalTotalSet: Money;
  discountAllocations: { allocatedAmountSet: Money }[];
  product?: { id: string; vendor: string; tags: string[]; metafield?: { value: string } };
  variant?: { id: string };
};
type Money = { shopMoney: { amount: string; currencyCode: string } };
type Ref = { quantity: number; lineItem: { id: string } };
export type SourceOrder = {
  id: string;
  updatedAt: string;
  name: string;
  createdAt: string;
  legacyResourceId: string;
  displayFinancialStatus: string;
  cancelledAt: string | null;
  totalRefundedSet: Money;
  totalOutstandingSet: Money;
  taxesIncluded: boolean;
  fulfillments: { id: string; status: string; deliveredAt: string | null; items: Ref[] }[];
  refunds: { id: string; items: (Ref & { subtotalSet: Money; totalTaxSet: Money })[] }[];
  lines: Line[];
};

export function splitOrder(order: SourceOrder, vendors: Vendor[], assignments: Map<string, string>) {
  const { lines, refunds, fulfillments, ...header } = order;
  const currency = order.totalRefundedSet.shopMoney.currencyCode;
  const digits =
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const unmatched: Line[] = [];
  const refundRows = refunds.flatMap((r) => r.items);
  const refunded = refundRows.reduce(
    (sum, x) =>
      sum.plus(x.subtotalSet.shopMoney.amount).plus(order.taxesIncluded ? 0 : x.totalTaxSet.shopMoney.amount),
    new Decimal(0),
  );
  let hold =
    !refunded.eq(order.totalRefundedSet.shopMoney.amount) ||
    (!order.cancelledAt && new Decimal(order.totalOutstandingSet.shopMoney.amount).gt(0));
  const groups = new Map<Vendor, Line[]>();
  for (const line of lines) {
    const tags = line.product?.tags.filter((t) => t.startsWith("vendor_id:")).map((t) => t.slice(10)) ?? [];
    const owner = assignments.get(line.id) || line.product?.metafield?.value;
    const name = line.vendor || line.product?.vendor;
    const matches = vendors.filter((v) =>
      owner
        ? v.id === owner
        : tags.length
          ? tags.length === 1 && tags[0] === v.id
          : !!name && v.shopify_vendor_name === name,
    );
    if (matches.length !== 1) {
      unmatched.push(line);
      continue;
    }
    const v = matches[0];
    groups.set(v, [...(groups.get(v) ?? []), line]);
  }
  const parts = Array.from(groups, ([vendor, items]) => {
    let net = new Decimal(0),
      refund = new Decimal(0),
      latest = 0,
      complete = true;
    const rows = items.map((line) => {
      const returned = refundRows.filter((r) => r.lineItem.id === line.id);
      const amount = returned.reduce((sum, r) => sum.plus(r.subtotalSet.shopMoney.amount), new Decimal(0));
      const gross = line.discountAllocations.reduce(
        (sum, x) => sum.minus(x.allocatedAmountSet.shopMoney.amount),
        new Decimal(line.originalTotalSet.shopMoney.amount),
      );
      const total = gross.minus(amount);
      if (
        total.isNegative() ||
        line.quantity - returned.reduce((n, x) => n + x.quantity, 0) !== line.currentQuantity
      )
        hold = true;
      refund = refund.plus(amount);
      net = net.plus(total);
      let delivered = 0;
      for (const f of fulfillments) {
        if (f.status !== "SUCCESS" || !f.deliveredAt) continue;
        const qty = f.items.filter((x) => x.lineItem.id === line.id).reduce((n, x) => n + x.quantity, 0);
        if (qty) {
          delivered += qty;
          latest = Math.max(latest, Date.parse(f.deliveredAt));
        }
      }
      if (delivered < line.currentQuantity) complete = false;
      return {
        id: line.id,
        title: line.title,
        sku: line.sku,
        product: line.product?.id,
        variant: line.variant?.id,
        qty: line.currentQuantity,
        total: total.toFixed(digits),
        price: gross.div(line.quantity || 1).toFixed(digits),
      };
    });
    return {
      vendor: vendor.id,
      rate: vendor.commission_rate,
      lines: rows,
      refund: refund.toFixed(digits),
      net: net.toFixed(digits),
      delivery: complete && latest ? new Date(latest).toISOString() : null,
    };
  });
  return { ...header, parts, unmatched, currency, digits, hold: hold || unmatched.length > 0 };
}
