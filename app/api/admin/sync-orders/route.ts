import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/permissions";
import { syncShopifyOrders } from "@/lib/orders";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  const ctx = await requireAdminApi();
  if ("error" in ctx) return ctx.error;
  try {
    const { error } = await createAdminClient().from("order_sync_state").select("id").limit(0);
    if (error?.code === "PGRST205") {
      const legacy = await import("@/lib/orders-before-015");
      return NextResponse.json({ ...await legacy.syncShopifyOrders(30), queued: 0 });
    }
    if (error) throw new Error(error.message);
    const result = await syncShopifyOrders(30);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Order sync failed." }, { status: 400 });
  }
}
