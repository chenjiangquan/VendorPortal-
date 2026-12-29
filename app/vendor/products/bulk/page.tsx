import { redirect } from "next/navigation";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { marketSettings } from "@/lib/vendor-markets";
import { enabledMarkets } from "@/lib/market-pricing";
import { LanguageProvider } from "@/lib/i18n";
import { BatchEditor } from "@/components/products/BatchEditor";
import { QuoteSheet } from "@/components/products/QuickPricing";

export default async function BulkPage({
  searchParams,
}: {
  searchParams: Promise<{ country?: string; ids?: string; from?: string }>;
}) {
  const { vendor } = await requireVendor();
  const { country, ids, from } = await searchParams;
  if (country) {
    const settings = await marketSettings(vendor.id);
    if (!enabledMarkets(settings).includes(country)) redirect("/vendor/markets");
    return (
      <LanguageProvider>
        <QuoteSheet target={country} settings={settings} />
      </LanguageProvider>
    );
  }
  const parsed = z
    .array(z.uuid())
    .min(1)
    .max(100)
    .safeParse(typeof ids === "string" ? ids.split(",") : []);
  if (!parsed.success) redirect("/vendor/products");
  const filters = new URLSearchParams(typeof from === "string" ? from : "");
  for (const key of [...filters.keys()])
    if (!["status", "sort", "direction"].includes(key)) filters.delete(key);
  return (
    <LanguageProvider>
      <BatchEditor ids={parsed.data} returnTo={"/vendor/products" + (filters.size ? "?" + filters : "")} />
    </LanguageProvider>
  );
}
