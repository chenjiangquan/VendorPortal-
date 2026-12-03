import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { buyerSession, handlePattern, portalOrigin, storefrontOrigin } from "@/lib/messaging";
import { syncBuyerCustomer } from "@/lib/enquiry-customer";
import { shopifyGraphQL } from "@/lib/shopify";

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== portalOrigin() || !req.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  const parsed = z.object({ email: z.email().max(254), product: z.string().regex(handlePattern).optional(),contact:z.uuid().optional(),single:z.boolean().optional() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const url = new URL("/api/messages/buyer/access", portalOrigin());
  if (parsed.data.product) url.searchParams.set("product", parsed.data.product);
  if (parsed.data.single && parsed.data.product) url.searchParams.set("view","brand");
  if (parsed.data.contact) url.searchParams.set("contact", parsed.data.contact);
  const supabase = await buyerSession();
  const { error } = await supabase.auth.signInWithOtp({ email: parsed.data.email, options: { emailRedirectTo: url.href } });
  if (error) return NextResponse.json({ error: "Could not send a sign-in link. Please try again later." }, { status: error.status === 429 ? 429 : 503 });
  return NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const product = req.nextUrl.searchParams.get("product");
  const result = code ? await (await buyerSession()).auth.exchangeCodeForSession(code) : null;
  const user = result?.data.user;
  const email = user?.email;
  const failed = !result || !!result.error || !user?.email_confirmed_at || !email;
  if (!failed) {
    after(async () => {
      try {
        await syncBuyerCustomer(email, "login", shopifyGraphQL);
      } catch {
        console.warn("Verified buyer login customer sync incomplete");
      }
    });
  }
  if(product&&handlePattern.test(product)&&req.nextUrl.searchParams.get("view")==="brand"){
    const url=failed?new URL("/messages",portalOrigin()):new URL("/products/"+product,storefrontOrigin());
    if(failed){url.searchParams.set("view","brand");url.searchParams.set("product",product);url.searchParams.set("expired","1");}
    else url.hash="message-brand";
    return NextResponse.redirect(url,{headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  }
  const contact=z.uuid().safeParse(req.nextUrl.searchParams.get("contact")).data;
  const url = failed || (contact&&!product) ? new URL("/messages", portalOrigin()) : new URL("/pages/messages", storefrontOrigin());
  if (product && handlePattern.test(product)) url.searchParams.set("product", product);
  if(contact)url.searchParams.set("contact",contact);
  if (failed) url.searchParams.set("expired", "1");
  return NextResponse.redirect(url, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
