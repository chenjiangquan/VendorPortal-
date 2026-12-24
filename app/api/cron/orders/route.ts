import { syncShopifyOrders, drainOrders } from "@/lib/orders";
export const maxDuration = 60;

export async function GET(req: Request) {
  const key = process.env.CRON_SECRET;
  if (!key || req.headers.get("authorization") !== "Bearer " + key) return new Response(null, { status: 401 });
  if (new URL(req.url).searchParams.has("worker")) return Response.json({ processed: await drainOrders() });
  return Response.json(await syncShopifyOrders());
}
