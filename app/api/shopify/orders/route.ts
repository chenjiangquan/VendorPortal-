import { createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { getShopifyConnection } from "@/lib/shopify";
import { enqueue, drainOrders } from "@/lib/orders";

export const maxDuration = 60;
export async function POST(req: Request) {
  const raw = Buffer.from(await req.arrayBuffer());
  const secret = process.env.SHOPIFY_CLIENT_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  const signature = Buffer.from(req.headers.get("x-shopify-hmac-sha256") || "", "base64");
  const expected = createHmac("sha256", secret).update(raw).digest();
  if (
    signature.length !== expected.length ||
    !timingSafeEqual(expected, signature) ||
    req.headers.get("x-shopify-shop-domain") !== (await getShopifyConnection()).shop
  )
    return new Response(null, { status: 401 });
  const body = JSON.parse(raw.toString());
  const topic = req.headers.get("x-shopify-topic") || "";
  const gid = topic.startsWith("orders/") ? body.admin_graphql_api_id : "gid://shopify/Order/" + body.order_id;
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(gid)) return new Response(null, { status: 400 });
  await enqueue(gid);
  after(async () => {
    await drainOrders(gid);
  });
  return new Response(null, { status: 200 });
}
