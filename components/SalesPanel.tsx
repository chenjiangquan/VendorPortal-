import { createAdminClient } from "@/lib/supabase/admin";
import { SalesReport } from "./SalesReport";

export async function SalesPanel({
  vendor,
  period,
  staff = false,
}: {
  vendor: string;
  period?: string;
  staff?: boolean;
}) {
  const days = period === "7" ? 7 : period === "90" ? 90 : 30;
  const { data, error } = await createAdminClient().rpc("vendor_sales", { factory: vendor, days });
  return <SalesReport key={days} reports={data ?? []} days={days} staff={staff} failed={!!error} />;
}
