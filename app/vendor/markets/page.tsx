import { ImportProducts } from "../products/import/ImportProducts";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { marketSettings } from "@/lib/vendor-markets";
import { availableCountries } from "@/lib/market-pricing";
import { DeliverySettings } from "@/components/products/DeliveryTemplates";

export default async function MarketsPage() {
  const { vendor } = await requireVendor();
  const settings = await marketSettings(vendor.id);
  return <DashboardShell role="vendor" title="Sales markets">
    <DeliverySettings initial={settings} />
    {!availableCountries.length && Object.values(settings).some(row => row.enabled) &&
      <div className="mt-6 max-w-4xl">
        <ImportProducts key={JSON.stringify(settings)} vendor={vendor.id} previewSettings={settings} />
      </div>}
  </DashboardShell>;
}
