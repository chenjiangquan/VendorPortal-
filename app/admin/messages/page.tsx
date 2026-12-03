import { redirect } from "next/navigation";
import { z } from "zod";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Inbox } from "@/components/messages/Inbox";
import { getSessionUser, requireRole } from "@/lib/auth";
import { canUseSupportInbox } from "@/lib/support-inbox";

export default async function AdminInbox({searchParams}:{searchParams:Promise<{contact?:string}>}){
  const contact=z.uuid().safeParse((await searchParams).contact).data;
  if(contact&&!await getSessionUser())redirect("/login?supportInbox="+contact);
  await requireRole("admin");
  if(!await canUseSupportInbox())redirect("/admin");
  return <DashboardShell title="Messages" role="admin" fullHeight><Inbox side="admin" contact={contact}/></DashboardShell>;
}
