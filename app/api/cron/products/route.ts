import { createAdminClient } from "@/lib/supabase/admin";
import { drainProducts } from "@/lib/product-jobs";
export const maxDuration = 60;
export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return new Response(null, { status: 401 });
  const { data } = await createAdminClient().from("product_worker").select("key").single();
  if (!data || auth !== "Bearer " + data.key) return new Response(null, { status: 401 });
  return Response.json({ processed: await drainProducts() });
}
