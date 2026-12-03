import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function vendorEnquiryEmail(db:SupabaseClient, contact:string, peer:string, messageId:number, origin:string, support=false) {
  // Read the cursor and the preceding buyer message in one snapshot. A vendor's own
  // reply does not end an unread batch, and a later send cannot hide this message.
  const query=db.from("inbox_threads").select("vendor_read,inbox_messages(id)");
  const {data:thread}=await (support?query.eq("id",contact):query.eq("buyer_id",contact).eq("vendor_id",peer))
    .eq("inbox_messages.sender","buyer")
    .lt("inbox_messages.id",messageId).order("id",{referencedTable:"inbox_messages",ascending:false})
    .limit(1,{referencedTable:"inbox_messages"}).single().throwOnError();
  if(thread.vendor_read>=messageId || (thread.inbox_messages[0]?.id??0)>thread.vendor_read)return null;
  const inbox=new URL(support?"/admin/messages":"/vendor/messages",origin);
  inbox.searchParams.set("contact",contact);
  return {key:"dsh-inbox-"+messageId, subject:"A buyer messaged you on Direct Source Home",
    text:"You have a new buyer enquiry. Open your conversation to read it and reply: "+inbox.href};
}

export function brandReplyEmail(email:string, brand:string, origin:string, now=new Date()) {
  const recipient=createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  const inbox=new URL("/messages",origin);
  inbox.searchParams.set("contact",brand);
  // The payload must stay identical for all replies sharing a Resend idempotency key.
  return {
    key:`brand-reply/${now.toISOString().slice(0,10)}/${brand}/${recipient}`,
    subject:"A brand replied to you on Direct Source Home",
    text:"You have a new reply. Open your conversation to read it and reply: "+inbox.href
  };
}
