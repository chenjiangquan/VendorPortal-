import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth";
import { enqueue, drainOrders } from "@/lib/orders";
import { revalidatePath } from "next/cache";

export async function Exceptions() {
  const db = createAdminClient();
  const [issues, vendors, jobs, mail] = await Promise.all([
    db.from("order_exceptions").select("*").eq("resolved", false),
    db.from("vendors").select("id,company_name").eq("status", "active"),
    db.from("order_jobs").select("gid,error", { count: "exact" }).order("error", { nullsFirst: false }).limit(5),
    db.from("order_mail").select("subject,error").not("error", "is", null).is("sent_at", null).limit(5),
  ]);
  if (issues.error || jobs.error || mail.error)
    return <p role="alert">Order sync unavailable. Check migration 015.</p>;
  async function assign(form: FormData) {
    "use server";
    await requireRole("admin");
    const admin = createAdminClient();
    const { data: v } = await admin
      .from("vendors")
      .select("id")
      .eq("id", form.get("vendor"))
      .eq("status", "active")
      .single()
      .throwOnError();
    const { data: r } = await admin
      .from("order_exceptions")
      .update({ assigned: v.id })
      .eq("line_id", form.get("line"))
      .eq("resolved", false)
      .select("gid")
      .single()
      .throwOnError();
    await enqueue(r.gid);
    await drainOrders(r.gid);
    revalidatePath("/admin/orders");
  }
  return (
    <div className="mb-4 space-y-2 text-sm">
      <p>
        Unmatched ({issues.data.length}) · Queued ({jobs.count})
      </p>
      {jobs.data.map(
        (j) =>
          j.error && (
            <p className="text-red-700" key={j.gid}>
              {j.gid}: {j.error}
            </p>
          ),
      )}
      {mail.data.map((m, i) => (
        <p key={i} className="text-red-700">
          {m.subject}: {m.error}
        </p>
      ))}
      {issues.data.map((x) => (
        <form
          key={x.line_id}
          action={assign}
          className="flex flex-wrap items-center gap-3 border-b border-line bg-white p-3"
        >
          <input type="hidden" name="line" value={x.line_id} />
          <span className="mr-auto">
            {x.order_name} · {x.title} · {x.sku}
          </span>
          <select className="max-w-full border p-2" name="vendor" required defaultValue="">
            <option value="">Select vendor</option>
            {vendors.data?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.company_name}
              </option>
            ))}
          </select>
          <button className="rounded-md bg-ink px-4 py-2 text-white">Assign & sync</button>
        </form>
      ))}
    </div>
  );
}
