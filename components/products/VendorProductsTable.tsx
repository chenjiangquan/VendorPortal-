"use client";

import { BatchEditor } from "./BatchEditor";
import { Progress } from "./DeliveryTemplates";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useI18n } from "@/lib/i18n";
import { getDisplayPrice } from "@/lib/product-pricing";
import { formatDate } from "@/lib/utils";
import { DuplicateProduct } from "./DuplicateProduct";

type VendorProductRow = {
  vendor_paused?: boolean;
  revision?: string;
  id: string;
  title: string;
  sku?: string | null;
  price?: number | null;
  stock?: number | null;
  status: string;
  created_at?: string | null;
  category?: string | null;
  product_type?: string | null;
  shopify_product_id?: string | null;
  has_variants?: boolean | null;
  product_variants?: { price?: number | null }[];
  product_change_requests?: { request_type: string; status: string }[];
};

export function VendorProductsTable({
  products,
  status,
  sort,
  direction
}: {
  products: VendorProductRow[];
  status?: string;
  sort?: string;
  direction?: string;
}) {
  const router = useRouter();
  const { t, language } = useI18n();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [loading, setLoading] = useState(false);
  const [editing,edit]=useState(false);
  const [batch,track]=useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const filteredProducts = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase();
    return products.filter((product) => {
      if (!term) return true;
      return [product.title, product.sku, product.category, product.product_type, product.shopify_product_id].some((value) => String(value ?? "").toLowerCase().includes(term));
    });
  }, [products, debouncedSearch]);
  const selectableIds = filteredProducts.filter((product) => product.status !== "archived").map((product) => product.id);
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));
  const selectedProducts = useMemo(() => products.filter((product) => selectedIds.includes(product.id)), [products, selectedIds]);
  const canEdit = selectedProducts.every(p=>p.status==="shopify_draft"&&!p.product_change_requests?.length)&&selectedProducts.length<=100;
  const submitProducts = selectedProducts.filter((product) => !product.revision && ["draft", "rejected"].includes(product.status));

  function toggleSelected(productId: string, checked: boolean) {
    setSelectedIds((current) => checked ? Array.from(new Set([...current, productId])) : current.filter((id) => id !== productId));
  }

  async function bulkDelete() {
    if (!selectedIds.length) return;
    const revisions = selectedProducts.flatMap(p => p.revision ? [p.revision] : []);
    const draftIds = selectedProducts.filter(p => p.status === "draft" && !p.revision).map(p => p.id);
    const productIds = selectedProducts.filter(p => p.status !== "draft").map(p => p.id);
    const count = revisions.length + draftIds.length;
    const message = [
      count ? t("product.permanentDelete").replace("{count}", String(count)) : "",
      productIds.length ? t("product.bulkDeleteConfirm") : ""
    ].filter(Boolean).join("\n");
    if (!window.confirm(message)) return;
    setLoading(true);
    const res = await fetch("/api/vendor/products/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds, revisions, draftIds })
    });
    const json = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      toast.error(json.error ?? t("product.bulkDeleteFailed"));
      return;
    }
    if (json.deletedDrafts) toast.success(language === "zh"
      ? `已永久删除 ${json.deletedDrafts} 份草稿，归档 ${json.archivedCount} 个产品，提交 ${json.requestCount} 个删除申请`
      : json.message);
    else if (!json.failedCount) toast.success(json.message ?? t("product.bulkDeleteSubmitted"));
    if (json.cleanupFailed) toast.warning(t("product.cleanupFailed"));
    if (json.failedCount) toast.error(t("product.productsFailed").replace("{count}", String(json.failedCount)));
    setSelectedIds([]);
    router.refresh();
  }

  async function bulkSubmit() {
    if (!submitProducts.length) {
      toast.error(t("product.selectSubmitProducts"));
      return;
    }
    setLoading(true);
    const res = await fetch("/api/vendor/products/bulk-submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds: submitProducts.map((product) => product.id) })
    });
    const json = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      console.error(json.details ?? json.error);
      toast.error(json.error ?? t("product.bulkSubmitFailed"));
      return;
    }
    toast.success(json.message ?? t("product.bulkSubmitSubmitted").replace("{count}", String(json.successCount ?? 0)));
    if (json.failedCount) toast.error(t("product.productsFailed").replace("{count}", String(json.failedCount)));
    setSelectedIds([]);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {editing&&<BatchEditor ids={selectedIds} close={id=>{edit(false);if(id!==undefined){track(id);setSelectedIds([]);router.refresh()}}}/>}
      <Progress key={batch} batch={batch}/>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm">
          <span className="text-sm font-semibold text-ink">{t("common.selected").replace("{count}", String(selectedIds.length))}</span>
          <div className="flex flex-wrap gap-2">
            <button disabled={loading || !submitProducts.length || selectedProducts.some(p => p.revision)} onClick={bulkSubmit} className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50">
              {loading ? t("common.submitting") : t("product.bulkSubmit")}
            </button>
            <button disabled={loading || !canEdit} title={language==="zh"?"一次最多100个无待审核申请的在线产品":"Up to 100 live products without pending requests"} onClick={()=>edit(true)} className="rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {language==="zh"?"批量编辑":"Bulk edit"}
            </button>
            <button disabled={loading} onClick={bulkDelete} className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">
              {loading ? t("common.submitting") : t("product.bulkDelete")}
            </button>
          </div>
        </div>
      )}
      <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("product.searchPlaceholder")} className="focus-ring w-full rounded-xl border border-line px-4 py-2 text-sm shadow-sm" />
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-panel text-xs uppercase text-slate-500">
            <tr>
              <th className="w-12 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={!selectableIds.length}
                  onChange={(event) => setSelectedIds(event.target.checked ? selectableIds : [])}
                  onClick={(event) => event.stopPropagation()}
                />
              </th>
              <SortableHeader label={t("product.title")} field="title" status={status} sort={sort} direction={direction} />
              <th className="px-4 py-3">SKU</th>
              <SortableHeader label={t("product.price")} field="price" status={status} sort={sort} direction={direction} />
              <th className="px-4 py-3">{t("product.stock")}</th>
              <th className="px-4 py-3">{t("product.status")}</th>
              <SortableHeader label={t("product.created")} field="created_at" status={status} sort={sort} direction={direction} />
              <th aria-label="Duplicate" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filteredProducts.map((product) => {
              const href = product.revision ? `/vendor/products/new?draft=${product.id}` : `/vendor/products/${product.id}`;
              const pending = product.product_change_requests?.filter((request) => request.status === "pending") ?? [];
              return (
                <tr key={product.id} onClick={() => router.push(href)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-4 py-3" onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(product.id)} disabled={loading || product.status === "archived"} onChange={(event) => toggleSelected(product.id, event.target.checked)} />
                  </td>
                  <td className="px-4 py-3">
                    <Link href={href} onClick={(event) => event.stopPropagation()} className="font-medium text-ink hover:underline">{product.title?.trim() || (language === "zh" ? "未命名草稿" : "Untitled draft")}</Link>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {pending.some((request) => request.request_type === "edit") && <StatusBadge status="update_pending" label={t("product.filterUpdatePending")} />}
                      {pending.some((request) => request.request_type === "delete") && <StatusBadge status="delete_pending" label={t("product.filterDeletePending")} />}
                    </div>
                  </td>
                  <td className="px-4 py-3">{product.sku || "-"}</td>
                  <td className="px-4 py-3">{getDisplayPrice(product)}</td>
                  <td className="px-4 py-3">{product.stock}</td>
                  <td className="px-4 py-3"><StatusBadge status={product.status} label={product.vendor_paused ? (language==="zh"?"已停售":"Paused") : product.status === "shopify_draft" ? t("product.statusLive") : undefined} /></td>
                  <td className="px-4 py-3">{mounted ? formatDate(product.created_at) : "—"}</td>
                  <td className="px-2" onClick={event=>event.stopPropagation()}>{!product.revision && <DuplicateProduct id={product.id} title={product.title}/>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!filteredProducts.length && <div className="p-8 text-center text-sm text-slate-500">{t("product.noProductsFound")}</div>}
      </div>

    </div>
  );
}

function SortableHeader({ label, field, status, sort, direction }: { label: string; field: string; status?: string; sort?: string; direction?: string }) {
  return (
    <th className="px-4 py-3">
      <Link href={sortHref(field, status, sort, direction)} className="inline-flex items-center gap-1 hover:text-ink">
        {label} <span>{sort === field ? direction === "asc" ? "↑" : "↓" : "↕"}</span>
      </Link>
    </th>
  );
}

function sortHref(field: string, status?: string, sort?: string, direction?: string) {
  const params = new URLSearchParams();
  if (status && status !== "active") params.set("status", status);
  if (sort !== field) {
    params.set("sort", field);
    params.set("direction", "asc");
  } else if (direction === "asc") {
    params.set("sort", field);
    params.set("direction", "desc");
  }
  const query = params.toString();
  return query ? `/vendor/products?${query}` : "/vendor/products";
}
