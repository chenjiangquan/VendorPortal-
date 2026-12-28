import { ImportProducts } from "../products/import/ImportProducts";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { vendorMarkets } from "@/lib/vendor-markets";
import { MarketSettings } from "@/components/products/MarketPricing";

export default async function MarketsPage() {
  const { vendor } = await requireVendor();
  const settings = await vendorMarkets(vendor.id);
  return <DashboardShell role="vendor" title="Sales markets">
    {settings ? <MarketSettings initial={settings} /> : <ImportProducts vendor={vendor.id} previewOnly />}
  </DashboardShell>;
}
