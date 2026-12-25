import { createHash } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanupSyncedProductImages } from "@/lib/storage-cleanup";

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const { data } = await createAdminClient().from("app_settings")
    .select("value").eq("key", "image_cleanup_token_sha256").maybeSingle();
  if (data?.value !== createHash("sha256").update(token).digest("hex"))
    return new Response(null, { status: 401 });

  const params = new URL(request.url).searchParams;
  const after = z.string().uuid().nullable().safeParse(params.get("after"));
  if (!after.success) return new Response(null, { status: 400 });
  try {
    return Response.json(await cleanupSyncedProductImages(after.data, params.get("apply") !== "true"));
  } catch (error) {
    console.error("Product image cleanup failed", error);
    return Response.json({ error: "Product image cleanup failed." }, { status: 500 });
  }
}
