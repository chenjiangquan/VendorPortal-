import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buyerSession, handlePattern, publicProduct, portalOrigin, storefrontOrigin, notifyRecipient } from "@/lib/messaging";
import { syncBuyerCustomer } from "@/lib/enquiry-customer";
import { shopifyGraphQL } from "@/lib/shopify";

const input = z.object({ task: z.enum(["threads","unread","directory","contact","resolve","history","read","send","logout"]),
  chat: z.literal("1").optional(), badges: z.literal("1").optional(),
  peer: z.uuid().optional(), product: z.string().regex(handlePattern).optional(),
  body: z.string().trim().min(1).max(4000).optional(), cursor: z.coerce.number().int().positive().safe().optional(),
  q: z.string().max(100).optional() }).strict();
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function handle(req: NextRequest, ctx: { params: Promise<{side: string}> }) {
  const { side } = await ctx.params;
  if (side !== "vendor" && side !== "buyer" && side !== "admin") return reply({ error: "Not found." }, 404);
  const post = req.method === "POST";
  if (post && (req.headers.get("origin") !== portalOrigin() || !req.headers.get("content-type")?.includes("application/json")))
    return reply({ error: "Invalid request origin." }, 403);
  const parsed = input.safeParse(post ? await req.json().catch(() => null) : Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return reply({ error: "Invalid message request." }, 400);
  const { task, peer, product, cursor, q, body, chat, badges } = parsed.data;
  if ((chat && (side === "buyer" || product || (side === "vendor" && peer) || !["history","send","read"].includes(task))) ||
      (badges && (side === "buyer" || task !== "unread"))) return reply({error:"Invalid channel."},400);
  if (post !== ["read","send","logout"].includes(task) || (task === "send" && !body) ||
    (["send","history","read"].includes(task) && !peer && !(chat && side === "vendor")) || (task === "read" && !cursor) ||
    (task === "resolve" && !product) || (product && (!["resolve","send"].includes(task) || side !== "buyer")) ||
    (side !== "buyer" && ["directory","logout","contact","resolve"].includes(task))) return reply({ error: "Invalid operation." }, 400);
  const supabase = side === "buyer" ? await buyerSession() : await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  function badge(count:number) {
    const res=reply(count); const origin=req.headers.get("origin");
    if (side==="buyer" && origin && [storefrontOrigin(),"https://www.directsourcehome.com"].includes(origin)) {
      res.headers.set("Access-Control-Allow-Origin", origin);res.headers.set("Access-Control-Allow-Credentials","true");res.headers.set("Vary","Origin");
    }
    return res;
  }
  if (!user || (side === "buyer" && !user.email_confirmed_at)) return task==="unread" && !badges ? badge(0) : reply({ error: "Sign in to see your messages." }, 401);
  if (task === "logout") { await supabase.auth.signOut({scope:"local"}); return reply(true); }
  try {
    const card = product ? await publicProduct(product) : null;
    if (product && !card) return reply({ error: "This product is unavailable." }, 404);
    const db = createAdminClient();
    const args = { actor: user.id, side, task, peer: peer ?? null, note: body ?? null, cursor_id: cursor ?? null };
    const support = () => db.rpc("vendor_support_box", args);
    const combined = badges || (side === "admin" && task === "threads");
    const [{ data, error }, extra] = await Promise.all([
      chat ? support() : db.rpc("message_box", { ...args, card, search_term: q || "" }),
      combined ? support() : null
    ]);
    if (error) {
      const mapped: Record<string,[number,string]> = { "42501":[403,"Conversation unavailable."],
        P0002:[404,"No active supplier was found for this product."], P0003:[409,"This product has more than one supplier match."],
        "22023":[400,"Supplier or product unavailable."], P0429:[429,"Please wait a minute before sending another message."] };
      const [status,message] = mapped[error.code] ?? [503,"Messages are temporarily unavailable."];
      console.warn("Inbox request failed", { task, code: error.code }); return reply({error:message},status);
    }
    if (extra?.error) console.warn("Support inbox unavailable", {code:extra.error.code});
    if (badges) return reply({inbox:Number(data), support:Number(extra?.data ?? 0)});
    if (extra && task === "threads") {
      return reply([...data, ...(extra.data ?? [])].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)));
    }
    if (chat && task === "send") {
      if (side === "vendor" && data.recipient) {
        after(async () => {
          try { await notifyRecipient(data.recipient, "vendorChat", data.id, data.contact); }
          catch { console.warn("Vendor chat notification failed", {id:data.id}); }
        });
      }
      return reply({id:data.id},201);
    }
    if (task === "send" && peer) {
      const email = user.email;
      if (side === "buyer" && email && user.email_confirmed_at && user.app_metadata.factory_enquiry_synced !== true) {
        after(async () => {
          try {
            await syncBuyerCustomer(email, "enquiry", shopifyGraphQL);
            // Only server-managed metadata: buyers cannot mark their own sync complete.
            const { error } = await createAdminClient().auth.admin.updateUserById(user.id, {
              app_metadata: { factory_enquiry_synced: true }
            });
            if (error) throw error;
          } catch {
            console.warn("Factory enquiry customer sync incomplete", { messageId: data.id });
          }
        });
      }
      after(async () => { try { await notifyRecipient(data.recipient,side,data.id,data.contact,peer,data.support===true); } catch { console.warn("Inbox notification failed", { id: data.id }); } });
      return reply({id:data.id},201);
    }
    return task==="unread" ? badge(Number(data)) : reply(data);
  } catch { return reply({error:"Cannot reach the messaging service. Please try again."},503); }
}
export { handle as POST, handle as GET };
