import { z } from "zod";
import { requireVendorApi } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { portalOrigin } from "@/lib/messaging";

const permissions = z
  .array(z.enum(["products", "orders", "sales"]))
  .min(1)
  .max(3);
const input = z.union([
  z.object({ user: z.string().uuid(), permissions, active: z.boolean() }),
  z.object({ email: z.string().trim().toLowerCase().email(), permissions }),
]);

export async function POST(request: Request) {
  const ctx = await requireVendorApi();
  if ("error" in ctx) return ctx.error;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const db = createAdminClient(),
    vendor = ctx.vendor.id,
    p = parsed.data;
  if ("user" in p) {
    const { error } = await db
      .from("vendor_staff")
      .update({ permissions: p.permissions, active: p.active })
      .eq("vendor_id", vendor)
      .eq("user_id", p.user)
      .select("user_id")
      .single();
    return new Response(null, { status: error ? 409 : 204 });
  }
  const { count, error } = await db
    .from("vendor_staff")
    .select("user_id", { count: "exact", head: true })
    .eq("vendor_id", vendor);
  if (error || count === null) return new Response(null, { status: 503 });
  if (count >= 20) return new Response(null, { status: 429 });
  const invite = await db.auth.admin.inviteUserByEmail(p.email, {
    redirectTo: portalOrigin() + "/reset-password",
  });
  const user = invite.data.user;
  if (invite.error || !user) return new Response(null, { status: 409 });
  const result = await db
    .from("vendor_staff")
    .insert({ user_id: user.id, email: p.email, vendor_id: vendor, permissions: p.permissions });
  return new Response(null, { status: result.error ? 500 : 204 });
}
