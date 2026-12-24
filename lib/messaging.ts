import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { brandReplyEmail, vendorChatEmail, vendorEnquiryEmail } from "@/lib/inbox-email";

export const buyerSession = () => createClient("dsh-buyer-inbox");
export const handlePattern = /^[a-z0-9][a-z0-9-]{0,254}$/;
export const portalOrigin = () => new URL(process.env.MESSAGE_PORTAL_ORIGIN || "https://vendors.directsourcehome.com").origin;
export const storefrontOrigin = () => new URL(process.env.MESSAGE_STOREFRONT_ORIGIN || "https://directsourcehome.com").origin;

export async function publicProduct(handle: string) {
  const origin = storefrontOrigin();
  const url = origin + "/products/" + handle;
  const response = await fetch(url + ".js", { cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Product lookup failed");
  const p = await response.json();
  if (p.handle !== handle || !p.title || !Number.isSafeInteger(p.id)) return null;
  const image = p.featured_image ? new URL(p.featured_image, origin) : null;
  return { title: String(p.title), url, image: image && (image.origin === origin ||
    (image.protocol === "https:" && image.hostname === "cdn.shopify.com")) ? image.href : null,
    seller: typeof p.vendor==="string"?p.vendor:"", gid: "gid://shopify/Product/" + p.id };
}

export async function notifyRecipient(email: string, incomingSide: string, id: number, contact:string, peer=contact, support=false) {
  const key = process.env.MESSAGE_RESEND_API_KEY, from = process.env.MESSAGE_EMAIL_FROM;
  if (!email || !key || !from) {
    if (incomingSide==="vendorChat") console.warn("Vendor support email is not configured.");
    return;
  }
  const mail=incomingSide==="vendorChat" ? vendorChatEmail(contact,id,portalOrigin())
    : incomingSide!=="buyer" ? brandReplyEmail(email,contact,storefrontOrigin())
    : await vendorEnquiryEmail(createAdminClient(),contact,peer,id,portalOrigin(),support);
  if(!mail)return;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json",
      "Idempotency-Key": mail.key },
    body: JSON.stringify({ from, to: [email], subject:mail.subject, text:mail.text, html:mail.html }),
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("Notification rejected");
}
