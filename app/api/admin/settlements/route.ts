import { requireAdminApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("delivery"),
    id: z.uuid(),
    proof: z.string().trim().min(4).max(500),
    at: z.iso.datetime(),
  }),
  z.object({
    action: z.literal("create"),
    vendor: z.uuid(),
    currency: z.string().length(3),
    expected: z.string().regex(/^\d+(\.\d+)?$/),
  }),
  z.object({
    action: z.literal("paid"),
    id: z.number().int().positive(),
    reference: z.string().trim().min(3).max(120),
  }),
  z.object({ action: z.literal("void"), id: z.number().int().positive() }),
]);

export async function POST(req: Request) {
  const ctx = await requireAdminApi();
  if ("error" in ctx) return ctx.error;
  const parsed = input.safeParse(await req.json());
  if (!parsed.success) return new Response(null, { status: 400 });
  const data = parsed.data,
    db = createAdminClient();
  try {
    if (data.action === "delivery") {
      if (Date.parse(data.at) > Date.now()) return new Response(null, { status: 400 });
      await db
        .from("vendor_orders")
        .update({ verified_delivery: data.at, delivery_proof: data.proof, verified_by: ctx.user.id })
        .eq("id", data.id)
        .lte("ordered_at", data.at)
        .is("verified_delivery", null)
        .is("delivered_at", null)
        .select("id")
        .single()
        .throwOnError();
    } else if (data.action === "create") {
      await db
        .rpc("create_payout", {
          factory: data.vendor,
          money_code: data.currency,
          expected: data.expected,
          actor: ctx.user.id,
        })
        .throwOnError();
    } else {
      await db
        .rpc("finish_payout", {
          batch: data.id,
          actor: ctx.user.id,
          receipt: data.action === "void" ? null : data.reference,
        })
        .throwOnError();
    }
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 409 });
  }
}
