import { redirect } from "next/navigation";
import { getProfile, getSessionUser } from "@/lib/auth";

export default async function DashboardRedirectPage() {
  const profile = await getProfile();
  if (!profile) redirect((await getSessionUser()) ? "/staff" : "/login");
  redirect(profile.role === "admin" ? "/admin" : "/vendor");
}
