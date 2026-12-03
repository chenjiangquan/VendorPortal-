import "server-only";
import { cache } from "react";
import { getProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const canUseSupportInbox=cache(async()=>{
  const profile=await getProfile();
  if(profile?.role!=="admin")return false;
  const {data}=await (await createClient()).from("app_settings").select("value")
    .eq("key","message_support_admin_id").maybeSingle();
  return data?.value===profile.id;
});
