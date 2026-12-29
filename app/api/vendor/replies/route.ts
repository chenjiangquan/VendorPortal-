import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { portalOrigin } from "@/lib/messaging";

const settings = z
  .object({
    templates: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(60),
          body: z.string().trim().min(1).max(4000),
        }),
      )
      .max(15),
    enabled: z.boolean(),
    message: z.string().trim().max(1000),
  })
  .strict()
  .refine((v) => !v.enabled || !!v.message);

export async function GET() {
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const { data, error } = await createAdminClient()
    .from("vendor_replies")
    .select("templates,enabled,message")
    .eq("vendor_id", ctx.vendor.id)
    .maybeSingle();
  if (error) return new Response(null, { status: 503 });
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(req: Request) {
  if (req.headers.get("origin") !== portalOrigin()) return new Response(null, { status: 403 });
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const parsed = settings.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { error } = await createAdminClient()
    .from("vendor_replies")
    .upsert({ vendor_id: ctx.vendor.id, ...parsed.data });
  return new Response(null, { status: error ? 503 : 204 });
}
