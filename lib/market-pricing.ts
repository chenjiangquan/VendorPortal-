import { z } from "zod";

import markets from "./market-catalogs.json" with { type: "json" };

export const currencies: Record<string, string> = Object.fromEntries(
  Object.entries(markets).map(([code, market]) => [code, market.currency])
);
export const configurableCountries = Object.keys(currencies);
// A deployment can restrict the rollout or set an empty list to pause sync.
const rollout = process.env.NEXT_PUBLIC_VENDOR_MARKETS;
export const availableCountries = rollout === undefined ? configurableCountries : rollout.split(",")
  .map(code => code.trim().toUpperCase()).filter(code => Object.hasOwn(currencies, code));

const country = z.string().regex(/^[A-Z]{2}$/).refine(code => Object.hasOwn(currencies, code));
const amount = z.string().regex(/^(?:\d{1,8}(?:\.\d{0,2})?)?$/);
const fee = z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/);
export const tiersSchema = z.array(z.object({ below: fee, shipping: fee })).max(30)
  .refine(rows => rows.every((row,i) => Number(row.below) > Number(rows[i-1]?.below ?? 0)));
export const settingsSchema = z.record(country, z.object({
  enabled: z.boolean(), shipping: amount, tiers: tiersSchema.optional()
})).refine(settings => !settings.JP?.tiers?.some(t => t.below.includes(".") || t.shipping.includes(".")));
export type Settings = z.infer<typeof settingsSchema>;
export function shippingFor(rule: Settings[string], price: string) {
  if (!rule.tiers?.length) return rule.shipping;
  if (!price) return "";
  return rule.tiers.find(t => Number(price) < Number(t.below))?.shipping ?? rule.shipping;
}
export const pricingSchema = z.record(country, z.object({
  template: z.uuid().optional(),
  revision: z.uuid().optional(),
  rate: amount.optional(),
  currency: z.string().length(3),
  items: z.record(z.string().startsWith("[").max(1000), z.object({
    price: amount, shipping: amount, compare: amount
  }))
}));
export type Pricing = z.infer<typeof pricingSchema>;
export type OptionValues = { option1_value?: string | null; option2_value?: string | null; option3_value?: string | null };
export function priceKey(row: OptionValues) {
  return JSON.stringify([row.option1_value, row.option2_value, row.option3_value].map(s => s?.trim() || ""));
}
export function enabledMarkets(settings: Settings) {
  return availableCountries.filter(code => settings[code]?.enabled);
}

type WorkbookRow = OptionValues & { price: number | null; compare_at_price: number | null };
export function workbookPricing(codes: string[], settings: Settings, rows: WorkbookRow[]): Pricing {
  if (!codes.length || codes.some(code => !settings[code]?.enabled || !settings[code].shipping ||
      currencies[code] !== currencies[codes[0]])) throw Error("Choose enabled markets with one currency and delivery rates.");
  return Object.fromEntries(codes.map(code => [code, {
    currency: currencies[code],
    items: Object.fromEntries(rows.map(row => [
      priceKey(row),
      { price: String(row.price), compare: String(row.compare_at_price ?? ""), shipping: shippingFor(settings[code], String(row.price)) }
    ]))
  }]));
}

export function total(price: string, shipping: string) {
  return ((Math.round(Number(price) * 100) + Math.round(Number(shipping) * 100)) / 100).toFixed(2);
}

export function pricingIssue(prices: Pricing, allowed: string[], variants: OptionValues[], submit: boolean, zh = false) {
  const keys = variants.map(priceKey);
  if (submit && (!Object.keys(prices).length || !allowed.length))
    return zh ? "请至少开启一个销售国家。" : "Enable at least one sales country.";
  if (submit && (!keys.length || new Set(keys).size !== keys.length))
    return zh ? "请检查规格是否重复或缺失。" : "Check for missing or duplicate variants.";
  for (const [code, market] of Object.entries(prices)) {
    if (!allowed.includes(code) || market.currency !== currencies[code])
      return code + (zh ? "：市场已关闭或币种已变更，请刷新。" : ": Market unavailable or currency changed. Refresh the page.");
    for (const key of keys) {
      const item = market.items[key];
      if (submit && (!item || !(Number(item.price) > 0) || !item.shipping))
        return code + (zh ? "：请填写每个规格的售价和运费，包邮填 0。" : ": Enter price and shipping for each variant. Use 0 for free shipping.");
      if (!item) continue;
      if (market.currency === "JPY" && Object.values(item).some(v => v.includes(".")))
        return zh ? "日元价格需为整数。" : "Enter whole yen amounts.";
      if (item.compare && item.price && Number(item.compare) <= Number(item.price))
        return zh ? "折扣前价格必须高于售价。" : "Compare-at price must exceed the item price.";
    }
    if (Object.keys(market.items).some(key => !keys.includes(key))) return "Variant prices are out of date.";
  }
}
