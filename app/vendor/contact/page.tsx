import { DashboardShell } from "@/components/layout/DashboardShell";
import { getSessionUser, requireVendor } from "@/lib/auth";
import { ContactForm } from "./ContactForm";

export default async function ContactPage() {
  await requireVendor();
  const user = await getSessionUser();
  return <DashboardShell role="vendor" title="Contact Us">
    <ContactForm email={user?.email ?? ""}/>
  </DashboardShell>;
}
