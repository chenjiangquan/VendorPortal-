import { requireAdminApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { after } from "next/server";
import { drainProducts } from "@/lib/product-jobs";
import { z } from "zod";
export const maxDuration = 60;
export async function GET(req: Request) {
  const ctx = await requireAdminApi();
  if (ctx.error) return ctx.error;
  const params = new URL(req.url).searchParams;
  const page = Math.max(0, Number(params.get("page")) || 0),
    state = params.get("state");
  const db = createAdminClient();
  let query = db
    .from("product_jobs")
    .select("id,created_at,due,kind,state,detail,attempts,vendor_products(title),vendors(company_name)", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .order("id")
    .range(page * 50, page * 50 + 49);
  if (state) query = query.eq("state", state);
  const { data, count } = await query.throwOnError();
  return Response.json({ data, count });
}
export async function POST(req: Request) {
  const ctx = await requireAdminApi();
  if (ctx.error) return ctx.error;
  const ids = z
    .array(z.uuid())
    .min(1)
    .max(50)
    .safeParse(await req.json());
  if (!ids.success) return new Response(null, { status: 400 });
  const db = createAdminClient();
  const { data } = await db
    .from("product_jobs")
    .select("id,product_id,created_at,payload,kind,vendor_products(updated_at)")
    .eq("state", "failed")
    .in("id", ids.data)
    .throwOnError();
  let count = 0;
  for (const j of data) {
    const { data: newer } = await db
      .from("product_jobs")
      .select("id")
      .eq("product_id", j.product_id)
      .gt("created_at", j.created_at)
      .limit(1)
      .throwOnError();
    if (
      newer.length ||
      (!["audit", "create", "images"].includes(j.kind) && j.payload.version !== (j.vendor_products as any)?.updated_at)
    )
      continue;
    const { data: updated } = await db
      .from("product_jobs")
      .update({ state: "queued", due: new Date().toISOString(), attempts: 0, notified: false, detail: null })
      .eq("id", j.id)
      .eq("state", "failed")
      .select("id");
    if (updated?.length) count++;
  }
  if (count)
    after(async () => {
      await drainProducts();
    });
  return Response.json({ count });
}
