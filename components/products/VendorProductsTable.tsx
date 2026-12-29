"use client";

import { ImageIcon, Search, ArrowUpDown, ArrowUp, ArrowDown, Trash2 } from "lucide-react";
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
  thumbnail?: string | null;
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

  async function deleteProducts(single?: VendorProductRow) {
    const targets = single ? [single] : selectedProducts;
    if (loading || !targets.length) return;
    const revisions = targets.flatMap(p => p.revision ? [p.revision] : []);
    const draftIds = targets.filter(p => p.status === "draft" && !p.revision).map(p => p.id);
    const productIds = targets.filter(p => p.status !== "draft").map(p => p.id);
    const count = revisions.length + draftIds.length;
    const message = [
      count ? t("product.permanentDelete").replace("{count}", String(count)) : "",
      productIds.length ? t("product.bulkDeleteConfirm") : ""
    ].filter(Boolean).join("\n");
    if (!window.confirm(single?.title?.trim() ? single.title + "\n" + message : message)) return;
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
    if (single) toggleSelected(single.id, false);
    else setSelectedIds([]);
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
    <div className="min-w-0 space-y-3 rounded-lg bg-white p-3">
      <Progress/>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-neutral-50 px-3 py-2">
          <span className="text-sm font-semibold text-ink">{t("common.selected").replace("{count}", String(selectedIds.length))}</span>
          <div className="flex flex-wrap gap-2">
            <button disabled={loading || !submitProducts.length || selectedProducts.some(p => p.revision)} onClick={bulkSubmit} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50">
              {loading ? t("common.submitting") : t("product.bulkSubmit")}
            </button>
            <button disabled={loading || !canEdit} title={language==="zh"?"一次最多100个无待审核申请的在线产品":"Up to 100 live products without pending requests"} onClick={()=>window.location.assign("/vendor/products/bulk?ids="+selectedIds.join(",")+"&from="+encodeURIComponent(window.location.search))} className="rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {language==="zh"?"批量编辑":"Bulk edit"}
            </button>
            <button disabled={loading} onClick={() => deleteProducts()} className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">
              {loading ? t("common.submitting") : t("product.bulkDelete")}
            </button>
          </div>
        </div>
      )}
      <label className="flex h-10 items-center gap-2 rounded-full border border-neutral-200 bg-white px-4 text-neutral-500 shadow-sm focus-within:border-neutral-500 focus-within:ring-1 focus-within:ring-neutral-500">
        <Search size={17} aria-hidden className="shrink-0" />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder={t("product.searchPlaceholder")} aria-label={t("product.searchPlaceholder")}
          className="min-w-0 flex-1 bg-transparent text-sm! text-neutral-900 outline-none placeholder:text-neutral-500" />
      </label>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-sm text-neutral-900 [&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:align-middle [&_input[type=checkbox]]:accent-neutral-800">
          <thead className="whitespace-nowrap text-[13px] text-neutral-600 [&_th]:bg-neutral-100 [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium">
            <tr>
              <th className="w-10 rounded-l-lg">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={!selectableIds.length}
                  onChange={(event) => setSelectedIds(event.target.checked ? selectableIds : [])}
                  onClick={(event) => event.stopPropagation()}
                />
              </th>
              <SortableHeader label={t("product.title")} field="title" status={status} sort={sort} direction={direction} />
              <th>{t("product.status")}</th>
              <th>{t("product.stock")}</th>
              <th>SKU</th>
              <SortableHeader label={t("product.price")} field="price" status={status} sort={sort} direction={direction} />
              <SortableHeader label={t("product.created")} field="created_at" status={status} sort={sort} direction={direction} />
              <th className="rounded-r-lg" aria-label={language === "zh" ? "操作" : "Actions"} />
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-neutral-100 [&_td]:px-3 [&_td]:py-1.5">
            {filteredProducts.map((product) => {
              const href = product.revision ? `/vendor/products/new?draft=${product.id}` : `/vendor/products/${product.id}`;
              const pending = product.product_change_requests?.filter((request) => request.status === "pending") ?? [];
              return (
                <tr key={product.id} onClick={() => router.push(href)} className={selectedIds.includes(product.id) ? "cursor-pointer bg-emerald-50" : "cursor-pointer hover:bg-neutral-50"}>
                  <td onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(product.id)} disabled={loading || product.status === "archived"} onChange={(event) => toggleSelected(product.id, event.target.checked)} />
                  </td>
                  <td className="w-[35%] min-w-64">
                    <div className="flex items-center gap-3">
                      <Thumbnail url={product.thumbnail} />
                      <div className="min-w-0 break-words">
                        <Link href={href} onClick={(event) => event.stopPropagation()} className="font-medium text-ink hover:underline">{product.title?.trim() || (language === "zh" ? "未命名草稿" : "Untitled draft")}</Link>
                        <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
                          {pending.some((request) => request.request_type === "edit") && <StatusBadge status="update_pending" label={t("product.filterUpdatePending")} />}
                          {pending.some((request) => request.request_type === "delete") && <StatusBadge status="delete_pending" label={t("product.filterDeletePending")} />}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td><StatusBadge className={`rounded-md! px-2! py-0.5! font-medium! ${product.vendor_paused ? "bg-neutral-200! text-neutral-700!" : product.status === "shopify_draft" ? "bg-lime-200! text-green-950!" : ""}`} status={product.status} label={product.vendor_paused ? (language==="zh"?"已停售":"Paused") : product.status === "shopify_draft" ? t("product.statusLive") : undefined} /></td>
                  <td className="tabular-nums">{product.stock}</td>
                  <td className="max-w-48 break-words">{product.sku || "—"}</td>
                  <td>{getDisplayPrice(product)}</td>
                  <td>{mounted ? formatDate(product.created_at) : "—"}</td>
                  <td onClick={event => event.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {!product.revision && <DuplicateProduct id={product.id} title={product.title}/>}
                      {product.status === "draft" && (
                        <button type="button" disabled={loading} title={t("product.deleteProduct")}
                          aria-label={t("product.deleteProduct") + " " + (product.title || "")}
                          onClick={() => deleteProducts(product)}
                          className="rounded-md p-2 text-red-600 hover:bg-red-50 disabled:opacity-50">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </td>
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

function Thumbnail({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState("");
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-400">
      {url && failed !== url ? (
        <img src={url} alt="" width={40} height={40} loading="lazy" decoding="async" referrerPolicy="no-referrer"
          className="size-full object-cover" onError={() => setFailed(url)} />
      ) : <ImageIcon size={18} aria-hidden />}
    </span>
  );
}

function SortableHeader({ label, field, status, sort, direction }: { label: string; field: string; status?: string; sort?: string; direction?: string }) {
  const Icon = sort === field ? direction === "asc" ? ArrowUp : ArrowDown : ArrowUpDown;
  return (
    <th>
      <Link href={sortHref(field, status, sort, direction)} className="inline-flex items-center gap-1 hover:text-ink">
        {label} <Icon size={13} className="text-neutral-400" />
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
