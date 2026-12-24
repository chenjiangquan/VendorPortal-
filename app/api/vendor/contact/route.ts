import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireVendorApi } from "@/lib/permissions";
import { portalOrigin } from "@/lib/messaging";
import { supportTopics } from "@/lib/support-topics";

const input=z.object({topic:z.enum(Object.keys(supportTopics) as (keyof typeof supportTopics)[]),message:z.string().trim().min(1).max(4000)}).strict();

export async function POST(req:Request) {
  if(req.headers.get("origin")!==portalOrigin()||!req.headers.get("content-type")?.includes("application/json"))
    return new Response(null,{status:403});
  const data=input.safeParse(await req.json().catch(()=>null));
  if(!data.success)return new Response(null,{status:400});
  const ctx=await requireVendorApi();
  if(ctx.error)return ctx.error;
  const {vendor,user}=ctx;
  if(!user.email||!user.email_confirmed_at)return new Response(null,{status:403});
  const key=process.env.MESSAGE_RESEND_API_KEY, from=process.env.MESSAGE_EMAIL_FROM;
  const unavailable=()=>new Response(null,{status:503});
  if(!key||!from)return unavailable();
  const db=createAdminClient();
  const {data:setting}=await db.from("app_settings").select("value").eq("key","message_support_admin_id").maybeSingle();
  if(!setting?.value)return unavailable();
  const [{data:profile},{data:recipient}]=await Promise.all([
    db.from("profiles").select("role").eq("id",setting.value).single(),
    db.auth.admin.getUserById(setting.value)
  ]);
  const to=recipient?.user?.email;
  if(profile?.role!=="admin"||!to)return unavailable();
  const {topic,message}=data.data;
  // One request per merchant per minute; identical retries reuse Resend's result.
  const res=await fetch("https://api.resend.com/emails",{
    method:"POST",signal:AbortSignal.timeout(8000),
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",
      "Idempotency-Key":"contact-"+vendor.id+"-"+Math.floor(Date.now()/60000)},
    body:JSON.stringify({from,to:[to],reply_to:user.email,
      subject:"Vendor Portal | "+supportTopics[topic]+" enquiry",
      text:["Direct Source Home | Vendor Portal","Vendor: "+vendor.company_name,"Reply to: "+user.email,"",message].join("\n")})
  }).catch(()=>null);
  if(res?.status===409||res?.status===429)return new Response(null,{status:429});
  return res?.ok?new Response(null,{status:204}):unavailable();
}
