import "server-only";
import { createClient } from "@/lib/supabase/server";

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
  if (p.handle !== handle || !p.title || !p.vendor || !Number.isSafeInteger(p.id)) return null;
  const image = p.featured_image ? new URL(p.featured_image, origin) : null;
  return { title: String(p.title), url, image: image && (image.origin === origin ||
    (image.protocol === "https:" && image.hostname === "cdn.shopify.com")) ? image.href : null,
    seller: String(p.vendor), gid: "gid://shopify/Product/" + p.id };
}

export async function notifyRecipient(email: string, incomingSide: string, id: number, contact:string) {
  const key = process.env.MESSAGE_RESEND_API_KEY, from = process.env.MESSAGE_EMAIL_FROM;
  if (!email || !key || !from) return;
  const inbox = new URL(incomingSide === "buyer" ? "/vendor/messages" : "/pages/messages",
    incomingSide === "buyer" ? portalOrigin() : storefrontOrigin());
  inbox.searchParams.set("contact",contact);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json",
      "Idempotency-Key": "dsh-inbox-" + id },
    body: JSON.stringify({ from, to: [email], subject: "New message on Direct Source Home",
      text: "You have a new message. Open your conversation to read and reply: " + inbox.href }),
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("Notification rejected");
}
