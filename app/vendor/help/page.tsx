import { DashboardShell } from "@/components/layout/DashboardShell";
import { requireVendor } from "@/lib/auth";
import { HelpCentre } from "./HelpCentre";

export default async function HelpPage() {
  await requireVendor();
  return <DashboardShell role="vendor" title="Help Centre"><HelpCentre/></DashboardShell>;
}
