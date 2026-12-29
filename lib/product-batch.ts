import { z } from "zod";
import {
  currencies,
  enabledMarkets,
  priceKey,
  shippingFor,
  pricingIssue,
  pricingSchema,
  total,
  type Pricing,
  type Settings,
  type OptionValues,
} from "./market-pricing";

export type Template = {
  id: string;
  name: string;
  revision: string;
  rates: Record<string, string>;
  count?: number;
};
export type Line = OptionValues & {
  id: string;
  sku: string;
  stock: number;
  price: number | null;
  compare_at_price: number | null;
};
export type Product = Line & {
  title: string;
  description_data?: { overview?: string[] };
  updated_at: string;
  vendor_paused: boolean;
  market_pricing: Pricing | null;
  has_variants: boolean;
  product_variants: Line[];
};
export const lines = (p: Product): Line[] => (p.has_variants ? p.product_variants : [p]);
export const amount = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/);
const singleChange = z
  .object({
    id: z.uuid(),
    version: z.string(),
    pause: z.boolean().optional(),
    template: z.uuid().optional(),
    revision: z.uuid().optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    missingOnly: z.literal(true).optional(),
    remove: z.boolean().optional(),
    shipping: amount.optional(),
    rows: z
      .array(
        z
          .object({
            id: z.uuid(),
            price: amount.optional(),
            expectedShipping: amount.optional(),
            compare: z.union([amount, z.literal("")]).optional(),
            stock: z.number().int().min(0).max(2147483647).optional(),
            before: z.number().int().optional(),
          })
          .strict(),
      )
      .max(100)
      .default([]),
  })
  .strict();
export const changeSchema = singleChange.extend({
  markets: z.array(singleChange.pick({country:true, shipping:true, rows:true}).required({country:true})).min(1).max(32).optional(),
});
export type Change = z.infer<typeof changeSchema>;
export type Patch = {
  id?: string;
  stock?: number;
  price?: number;
  compare?: number | null;
  markets?: Pricing;
  paused?: boolean;
  status?: string;
};
export function rate(template: Template, code: string) {
  const value = template.rates[code];
  if (!value) throw Error(code + ": missing template rate / 模板缺少运费");
  return value;
}
export function applyRate(m: Pricing[string], shipping: string, template?: Template) {
  return {
    currency: m.currency,
    ...(template && { template: template.id, revision: template.revision, rate: shipping }),
    items: Object.fromEntries(Object.entries(m.items).map(([key, item]) => [key, { ...item, shipping }])),
  };
}
export function plan(p: Product, c: Change, settings: Settings, template?: Template) {
  if (p.id !== c.id || p.updated_at !== c.version) throw Error("Refresh product / 商品已更新，请刷新");
  const patch: Patch = {},
    variants: Patch[] = [],
    rows = lines(p);
  const changes = new Map(c.rows.map((x) => [x.id, x]));
  if (!rows.length || changes.size !== c.rows.length || c.rows.some((x) => !rows.some((r) => r.id === x.id)))
    throw Error("Invalid variants / 规格已变化");
  const enabled = enabledMarkets(settings);
  if (c.pause !== undefined) {
    if (p.vendor_paused === c.pause) throw Error("Already in target state / 状态已变更");
    patch.paused = c.pause;
    patch.status = c.pause ? "DRAFT" : "ACTIVE";
  }
  const markets = p.market_pricing && pricingSchema.parse(p.market_pricing);
  const code = c.country;
  if (c.missingOnly && (!markets || !code || markets[code] || p.vendor_paused || c.remove ||
      c.pause !== undefined || c.rows.some(r=>r.stock !== undefined) || !Object.keys(markets).length))
    throw Error("Not eligible / 仅可补充缺失的国家报价");
  if (c.template) {
    if (!markets || !template || template.id !== c.template || c.revision !== template.revision)
      throw Error("Template changed / 模板已变化，请刷新");
    if (!c.missingOnly) for (const [key, m] of Object.entries(markets)) {
      if (!enabled.includes(key)) continue;
      markets[key] = applyRate(m, rate(template, key), template);
    }
  }
  if (c.markets && (code || c.pause !== undefined || c.template || c.remove || c.shipping !== undefined ||
      new Set(c.markets.map(m => m.country)).size !== c.markets.length))
    throw Error("Conflicting market changes / 国家修改冲突");
  for (const entry of c.markets ?? (code ? [c] : [])) {
    const code = entry.country!;
    const edits = new Map(entry.rows.map(r => [r.id, r]));
    if (c.markets && (edits.size !== entry.rows.length || entry.rows.some(r =>
        r.stock !== undefined || r.before !== undefined || !rows.some(row => row.id === r.id))))
      throw Error("Invalid market variants / 国家规格无效");
    if (!markets || !enabled.includes(code)) throw Error("Market unavailable / 请先开启销售国家");
    if (c.remove) {
      delete markets[code];
      if (!Object.keys(markets).some((k) => enabled.includes(k)))
        throw Error("Use pause for last country / 请使用停售功能");
    } else {
      const market = markets[code] ?? { currency: currencies[code], items: {} };
      for (const row of rows) {
        const edit = edits.get(row.id),
          key = priceKey(row),
          old = market.items[key];
        const price = edit?.price ?? old?.price ?? "";
        const shipping = old?.shipping ?? shippingFor(settings[code], price);
        if (edit?.expectedShipping !== undefined && shipping !== edit.expectedShipping)
          throw Error("Delivery rate changed / 运费已变化，请刷新");
        market.items[key] = {
          price,
          compare: edit?.compare ?? old?.compare ?? "",
          shipping,
        };
      }
      if (c.missingOnly && c.shipping === undefined) {
        if (rows.some(row => !changes.get(row.id)?.expectedShipping)) throw Error("Missing delivery / 缺少运费");
        markets[code] = market;
      } else if (c.missingOnly) {
        const shipping = template ? rate(template, code) : settings[code].shipping;
        if ((!template && settings[code].tiers?.length) || c.shipping !== shipping) throw Error("Delivery rate changed / 运费已变化，请刷新");
        markets[code] = applyRate(market, shipping, template);
      } else markets[code] = entry.shipping === undefined ? market : applyRate(market, entry.shipping);
    }
  }
  if (markets) {
    const active = Object.fromEntries(Object.entries(markets).filter(([key]) => enabled.includes(key)));
    const issue = pricingIssue(active, enabled, rows, true);
    if (issue && (c.template || code || c.markets || c.pause === false)) throw Error(issue);
    if (c.template || code || c.markets) patch.markets = markets;
  }
  for (const row of rows) {
    const edit = changes.get(row.id);
    if (!edit) continue;
    const target: Patch = p.has_variants ? { id: row.id } : patch;
    if (edit.stock !== undefined) {
      if (edit.before === undefined) throw Error("Missing inventory snapshot");
      target.stock = edit.stock;
    }
    if (edit.price !== undefined || edit.compare !== undefined) {
      if ((markets && !code) || c.remove) throw Error("Select country / 请选择国家");
      if (!markets) {
        const price = Number(edit.price ?? row.price),
          compare =
            edit.compare === undefined
              ? row.compare_at_price
              : edit.compare === ""
                ? null
                : Number(edit.compare);
        if (!(price > 0) || (compare != null && compare <= price))
          throw Error("Check price / 请检查售价及折扣前价格");
        target.price = price;
        target.compare = compare;
      }
    }
    if (p.has_variants && Object.keys(target).length > 1) variants.push(target);
  }
  return { patch, variants };
}
export function adjust(value: string, mode: string, input: string, ends99 = false) {
  if (!input.trim() || !Number.isFinite(Number(input))) throw Error("Enter amount / 请输入金额");
  const n = Number(input),
    base = Number(value);
  if (mode !== "set" && !value) throw Error("Set initial price / 请先填写原价");
  const next = mode === "percent" ? base * (1 + n / 100) : mode === "add" ? base + n : n;
  return (ends99 ? Math.floor(next) + 0.99 : next).toFixed(2);
}
export function delivered(item: { price: string; shipping: string }) {
  return item.price && item.shipping ? total(item.price, item.shipping) : "";
}
export function quotePrice(base: string, fx: number, percent: number, currency: string) {
  if (!(Number(base)>0 && fx>0 && percent > -100)) return "";
  const scale = currency === "JPY" ? 1 : 100;
  const value = Number(base) * fx * (1 + percent / 100);
  const rounded = Math.round((value + Number.EPSILON * value) * scale) / scale;
  return rounded > 0 && rounded < 1e8 ? rounded.toFixed(scale === 1 ? 0 : 2) : "";
}
