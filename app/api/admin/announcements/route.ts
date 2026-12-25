import { z } from "zod";
import { requireAdminApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
export async function POST(request: Request) {
  const ctx = await requireAdminApi();
  if ("error" in ctx) return ctx.error;
  const parsed = z
    .union([
      z.object({ withdraw: z.string().uuid() }),
      z.object({
        vendor: z.union([z.literal("all"), z.string().uuid()]),
        title: z.string().trim().min(1).max(120),
        body: z.string().trim().min(1).max(4000),
      }),
    ])
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const p = parsed.data;
  const table = createAdminClient().from("portal_announcements");
  const { error } =
    "withdraw" in p
      ? await table.update({ withdrawn_at: new Date().toISOString() }).eq("id", p.withdraw)
      : await table.insert({
          title: p.title,
          body: p.body,
          author: ctx.user.id,
          vendor_id: p.vendor === "all" ? null : p.vendor,
        });
  return new Response(null, { status: error ? 500 : 204 });
}
