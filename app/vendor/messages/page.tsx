import { getSessionUser, requireVendor } from "@/lib/auth";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Inbox } from "@/components/messages/Inbox";
export default async function VendorInbox({searchParams}:{searchParams:Promise<{contact?:string}>}){
  const contact=z.uuid().safeParse((await searchParams).contact).data;
  if(contact && !await getSessionUser())redirect("/login?inbox="+contact);
  await requireVendor();
  return <DashboardShell title="Messages" role="vendor" fullHeight><Inbox side="vendor" contact={contact}/></DashboardShell>;
}
