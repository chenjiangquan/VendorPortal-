import { redirect } from "next/navigation";
import Link from "next/link";
import { getSessionUser, signOut } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { SalesPanel } from "@/components/SalesPanel";
import { LanguageProvider } from "@/lib/i18n";
import { TranslatedText } from "@/components/ui/TranslatedText";
import { LanguageSelect } from "@/components/layout/LanguageSelect";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default async function Staff({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; days?: string; page?: string }>;
}) {
  const user = await getSessionUser();
  if (!user?.email_confirmed_at || !user.email) redirect("/login");
  const db = createAdminClient();
  const { data: member } = await db
    .from("vendor_staff")
    .select("vendor_id,permissions,vendors!inner(company_name)")
    .eq("user_id", user.id)
    .eq("email", user.email.toLowerCase())
    .eq("active", true)
    .eq("vendors.status", "active")
    .maybeSingle();
  if (!member) redirect("/login?suspended=1");
  const vendor = member.vendor_id;
  const company = Array.isArray(member.vendors) ? member.vendors[0] : member.vendors;
  const params = await searchParams;
  const tabs = (["products", "orders", "sales"] as const).filter((k) => member.permissions.includes(k));
  const tab = tabs.find((k) => k === params.tab) ?? tabs[0];
  if (!tab) redirect("/login?suspended=1");
  const page = Math.max(0, Number.parseInt(params.page || "0") || 0);
  const start = page * 40;
  const products =
    tab === "products"
      ? (
          await db
            .from("vendor_products")
            .select(
              "id,title,sku,status,stock,product_variants(sku,stock,option1_value,option2_value,option3_value)",
            )
            .eq("vendor_id", vendor)
            .neq("status", "archived")
            .order("updated_at", { ascending: false })
            .range(start, start + 40)
            .throwOnError()
        ).data
      : [];
  const orders =
    tab === "orders"
      ? (
          await db
            .from("vendor_orders")
            .select(
              "id,shopify_order_name,status,ordered_at,financial_status,vendor_order_items(title,sku,quantity)",
            )
            .eq("vendor_id", vendor)
            .order("ordered_at", { ascending: false })
            .range(start, start + 40)
            .throwOnError()
        ).data
      : [];
  return (
    <LanguageProvider>
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-xl font-semibold">
            {company.company_name} · <TranslatedText translationKey="nav.team" fallback="Team" />
          </h1>
          <form action={signOut}>
            <button className="rounded-md border bg-white px-4 py-2 text-sm">Sign out</button>
          </form>
        </header>
        <nav className="flex flex-wrap gap-2">
          {tabs.map((k) => (
            <Link
              key={k}
              href={"/staff?tab=" + k}
              className={
                "rounded-md px-4 py-2 text-sm " + (tab === k ? "bg-[#103f27] text-white" : "bg-white")
              }
            >
              <TranslatedText translationKey={`nav.${k}`} fallback={k} />
            </Link>
          ))}
        </nav>
        {tab === "sales" ? (
          <SalesPanel vendor={vendor} period={params.days} staff />
        ) : (
          <section className="divide-y divide-line rounded-lg border border-line bg-white px-5 text-sm">
            {products.slice(0, 40).map((p) => (
              <div className="py-4" key={p.id}>
                <div className="flex justify-between gap-3">
                  <strong>{p.title}</strong>
                  <StatusBadge status={p.status} />
                </div>
                {p.product_variants.length ? (
                  p.product_variants.map((v, i) => (
                    <p key={i}>
                      {[v.option1_value, v.option2_value, v.option3_value, v.sku].filter(Boolean).join(" · ")}{" "}
                      × {v.stock}
                    </p>
                  ))
                ) : (
                  <p>
                    {p.sku} · <TranslatedText translationKey="product.stock" fallback="Stock" />: {p.stock}
                  </p>
                )}
              </div>
            ))}
            {orders.slice(0, 40).map((o) => (
              <div key={o.id} className="py-4">
                <strong>
                  {o.shopify_order_name} · {o.ordered_at?.slice(0, 10)}
                </strong>{" "}
                · {o.financial_status} <StatusBadge status={o.status} />
                {o.vendor_order_items.map((i, n) => (
                  <p key={n}>
                    {i.title} · {i.sku} × {i.quantity}
                  </p>
                ))}
              </div>
            ))}
            {!products.length && !orders.length && <p className="py-8 text-center">No records</p>}
            <div className="flex justify-between py-2">
              {page > 0 && <Link href={`/staff?tab=${tab}&page=${page - 1}`}>Previous</Link>}
              {products.length + orders.length > 40 && (
                <Link href={`/staff?tab=${tab}&page=${page + 1}`}>Next</Link>
              )}
            </div>
          </section>
        )}
        <div className="max-w-56">
          <LanguageSelect />
        </div>
      </main>
    </LanguageProvider>
  );
}
