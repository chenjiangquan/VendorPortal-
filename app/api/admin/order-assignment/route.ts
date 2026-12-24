import { requireAdminApi } from "@/lib/permissions";
import { applyAdminOrder, historyPage } from "@/lib/orders";
import { z } from "zod";

export const maxDuration = 60;
const input = z.union([
  z.object({ history: z.literal(true), after: z.string().max(2048).nullable() }),
  z.object({
    gid: z.string().regex(/^gid:\/\/shopify\/Order\/\d+$/),
    line: z.string().regex(/^gid:\/\/shopify\/LineItem\/\d+$/),
    target: z.string().uuid(),
    previous: z.string().uuid().nullable(),
  }),
]);
export async function POST(request: Request) {
  const ctx = await requireAdminApi();
  if ("error" in ctx) return ctx.error;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid assignment request." }, { status: 400 });
  const data = parsed.data;
  try {
    if ("history" in data) return Response.json(await historyPage(data.after, ctx.user.id));
    await applyAdminOrder(data.gid, ctx.user.id, data);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Order sync failed." }, { status: 409 });
  }
}
