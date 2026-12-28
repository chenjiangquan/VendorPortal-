import { createAdminClient } from "@/lib/supabase/admin";
import { availableCountries, enabledMarkets, pricingIssue, pricingSchema, settingsSchema, type OptionValues } from "./market-pricing";

export async function vendorMarkets(vendor: string) {
  if (!availableCountries.length) return null;
  return marketSettings(vendor);
}

export async function marketSettings(vendor: string) {
  const { data, error } = await createAdminClient().from("vendor_markets").select("settings").eq("vendor_id", vendor).maybeSingle();
  if (error) throw error;
  return settingsSchema.parse(data?.settings ?? {});
}

type Line = OptionValues & { price?: unknown; compare_at_price?: unknown };
type Draft = Line & { market_pricing?: unknown; has_variants?: boolean; variants?: Line[]; product_variants?: Line[] };

export async function marketError(vendor: string, doc: Draft, managed: boolean, submit = false) {
  if (!managed) return doc.market_pricing != null ? "Existing pricing mode cannot be changed." : null;
  const settings = await vendorMarkets(vendor);
  if (!settings) return "Market pricing is unavailable.";
  const rows = doc.variants ?? doc.product_variants ?? [];
  if ([doc, ...rows].some(r => [r.price,r.compare_at_price].some(n => n != null && n !== "")))
    return "Use country pricing only.";
  const parsed = pricingSchema.safeParse(doc.market_pricing);
  if (!parsed.success) return "Invalid market pricing.";
  return pricingIssue(parsed.data, enabledMarkets(settings), doc.has_variants ? rows : [{}], submit);
}
