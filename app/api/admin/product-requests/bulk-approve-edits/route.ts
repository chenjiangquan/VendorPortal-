import { after, NextResponse } from "next/server";
import { drainProducts } from "@/lib/product-jobs";
export const maxDuration = 60;
import { requireAdminApi } from "@/lib/permissions";
import { approveEditRequest } from "@/lib/product-request-actions";

export async function POST(request: Request) {
  const ctx = await requireAdminApi();
  if ("error" in ctx) return ctx.error;
  const body = await request.json().catch(() => ({}));
  const requestIds = Array.isArray(body.requestIds) ? body.requestIds.filter((id: unknown): id is string => typeof id === "string") : [];
  if (!requestIds.length) return NextResponse.json({ error: "Select at least one edit request." }, { status: 400 });

  let successCount = 0;
  let queued = false;
  const failedItems: { id: string; title?: string; error: string }[] = [];
  for (const id of requestIds) {
    try {
      const result = await approveEditRequest(ctx, id);
      if (result.imagesQueued) queued = true;
      successCount += 1;
    } catch (error) {
      failedItems.push({ id, error: error instanceof Error ? error.message : "Approval failed." });
    }
  }

  if (queued) after(async () => { await drainProducts(); });
  return NextResponse.json({ successCount, failedCount: failedItems.length, failedItems });
}
