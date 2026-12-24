import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

function inboxNotice(inbox: URL, audience: "vendor" | "support" | "buyer" | "vendorChat") {
  const buyer = audience === "buyer";
  const chat = audience === "vendorChat";
  const portal = buyer ? "My messages" : audience === "support" || chat ? "Support inbox" : "Vendor Portal";
  const heading = chat ? "A vendor needs your help" : buyer ? "A brand replied to your enquiry" : "You have a new buyer enquiry";
  const intro = chat ? "A vendor sent you a message via live chat in the Direct Source Home Vendor Portal."
    : buyer ? "The brand you contacted on Direct Source Home has sent you a reply. Open your conversation to read it or send a follow-up."
    : audience === "support" ? "A buyer enquiry is waiting in your support inbox."
    : "A buyer contacted your brand on Direct Source Home.";
  const action = chat ? "Reply to vendor" : buyer ? "View brand reply" : "Reply to buyer";
  const alternative = buyer ? "You can also open My messages from the Direct Source Home storefront."
    : "You can also sign in to the Vendor Portal and choose Messages from the sidebar.";
  // URL is built from the configured origin and URLSearchParams, not message content.
  const href = inbox.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading}</title></head>
<body style="margin:0;background:#f3f5f3;color:#182d29;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dce3de;text-align:left">
<tr><td bgcolor="#193c35" style="padding:22px 26px;color:#ffffff;font-size:22px;font-weight:bold">Direct Source Home</td></tr>
<tr><td style="padding:28px 26px">
<p style="margin:0 0 10px;color:#52665e;font-size:13px;font-weight:bold">${buyer ? portal : portal + " &middot; Messages"}</p>
<h1 style="margin:0 0 14px;font-size:26px;line-height:1.25">${heading}</h1>
<p style="margin:0 0 22px;font-size:16px;line-height:1.5">${intro}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#205447" style="border-radius:4px;mso-padding-alt:12px 20px"><a href="${href}" style="display:inline-block;padding:12px 20px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">${action}</a></td></tr></table>
<p style="margin:12px 0 0;color:#52665e;font-size:13px">Opens ${inbox.hostname}</p>
</td></tr>
<tr><td style="border-top:1px solid #dce3de;padding:18px 26px;color:#495d55;font-size:13px;line-height:1.6">${alternative} Replies to this email are not monitored.</td></tr>
</table></td></tr></table></body></html>`;
  return { html, text: `Direct Source Home | ${portal}\n\n${intro}\n\n${alternative} Replies to this email are not monitored.\n\n${action}: ${inbox.href}` };
}

export function vendorChatEmail(contact: string, messageId: number, origin: string) {
  const inbox = new URL("/admin/messages", origin);
  inbox.searchParams.set("contact", contact);
  return { key: "vendor-chat-" + messageId, subject: "New vendor support message | Direct Source Home",
    ...inboxNotice(inbox, "vendorChat") };
}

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
    ...inboxNotice(inbox,support?"support":"vendor")};
}

export function brandReplyEmail(email:string, brand:string, storefront:string, now=new Date()) {
  const recipient=createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  const inbox=new URL("/?view=dsh-messages",storefront);
  inbox.searchParams.set("contact",brand);
  // The payload must stay identical for all replies sharing a Resend idempotency key.
  return {
    key:`brand-reply/${now.toISOString().slice(0,10)}/${brand}/${recipient}`,
    subject:"A brand replied to you on Direct Source Home",
    ...inboxNotice(inbox,"buyer")
  };
}
