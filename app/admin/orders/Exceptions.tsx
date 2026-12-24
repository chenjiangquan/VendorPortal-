import { createAdminClient } from "@/lib/supabase/admin";
import { Assignment } from "./Assignment";
import Link from "next/link";

export async function Exceptions({
  center,
  page,
  search,
}: {
  center: boolean;
  page: number;
  search: string;
}) {
  const db = createAdminClient();
  const pending = db
    .from("order_exceptions")
    .select("*", { count: "exact" })
    .eq("resolved", false)
    .order("line_id")
    .limit(50);
  const items = db
    .from("vendor_order_items")
    .select(
      "id,shopify_line_item_id,title,sku,vendor_id,vendor_orders!inner(shopify_order_gid,shopify_order_name,vendors(company_name))",
      { count: "exact" },
    )
    .order("shopify_line_item_id", { ascending: false })
    .range(page * 50, page * 50 + 49);
  if (search) {
    pending.ilike("order_name", "%" + search + "%");
    items.ilike("vendor_orders.shopify_order_name", "%" + search + "%");
  }
  const link = "/admin/orders?status=Assignments&q=" + encodeURIComponent(search) + "&page=";
  const [issues, vendors, jobs, mail] = await Promise.all([
    pending,
    db.from("vendors").select("id,company_name").eq("status", "active"),
    db
      .from("order_jobs")
      .select("gid,error", { count: "exact" })
      .order("error", { nullsFirst: false })
      .limit(5),
    db.from("order_mail").select("subject,error").not("error", "is", null).is("sent_at", null).limit(5),
  ]);
  if (issues.error || jobs.error || mail.error || vendors.error)
    return <p role="alert">Order sync unavailable. Check migration 015.</p>;
  const assigned = center ? await items.throwOnError() : null;
  return (
    <div className="mb-4 space-y-2 text-sm">
      {center && (
        <form className="flex gap-2">
          <input type="hidden" name="status" value="Assignments" />
          <input
            type="search"
            name="q"
            aria-label="Order number"
            placeholder="Order number"
            defaultValue={search}
            maxLength={80}
            className="min-w-0 flex-1 rounded-lg border border-line bg-white p-2"
          />
          <button className="rounded-lg bg-ink px-4 text-white">Search</button>
        </form>
      )}
      <p>
        Unmatched ({issues.count}) · Queued ({jobs.count})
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
        <Assignment
          key={x.line_id}
          gid={x.gid}
          line={x.line_id}
          previous={null}
          name="Unmatched"
          description={[x.order_name, x.title, x.sku].filter(Boolean).join(" · ")}
          vendors={vendors.data ?? []}
        />
      ))}
      {assigned && (
        <>
          <h2 className="pt-4 font-semibold">Assigned items ({assigned.count})</h2>
          {assigned.data.map((x) => {
            const o = Array.isArray(x.vendor_orders) ? x.vendor_orders[0] : x.vendor_orders;
            const v = Array.isArray(o.vendors) ? o.vendors[0] : o.vendors;
            return (
              <Assignment
                key={x.id}
                gid={o.shopify_order_gid}
                line={x.shopify_line_item_id}
                previous={x.vendor_id}
                name={v?.company_name ?? x.vendor_id}
                description={[o.shopify_order_name, x.title, x.sku].filter(Boolean).join(" · ")}
                vendors={vendors.data ?? []}
              />
            );
          })}
          <div className="flex gap-4">
            {page > 0 && <Link href={link + (page - 1)}>Previous</Link>}
            {(assigned.count ?? 0) > (page + 1) * 50 && <Link href={link + (page + 1)}>Next</Link>}
          </div>
        </>
      )}
    </div>
  );
}
