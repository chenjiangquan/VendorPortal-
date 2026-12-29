"use client";
import { useEffect, useState } from "react";
import { RefreshCw, Check, Search, MapPin, Download, Upload, History } from "lucide-react";
import { toast } from "sonner";
import { download, readSheet } from "@/lib/workbook";
import { useI18n } from "@/lib/i18n";

type Row = { id: string; productId: string; title: string; sku: string; item: string; stock: number | null };
type Data = {
  location: { locationId: string; name: string };
  rows: Row[];
  history: { created_at: string; metadata: Row & { before: number } }[];
};
const button =
  "inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-sm! font-medium! hover:bg-panel disabled:opacity-50";
const url = "/api/vendor/inventory";
export function Inventory() {
  const { language, t } = useI18n();
  const tr = (a: string, b: string) => (language === "zh" ? b : a);
  const [data, setData] = useState<Data>(),
    [busy, setBusy] = useState(false),
    [edits, setEdits] = useState<Record<string, number>>({});
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(0);
  const rows = data?.rows ?? [];
  const level = (r: Row) => (r.stock === null ? 4 : r.stock <= 0 ? 3 : r.stock < 5 ? 2 : 1);
  const labels = [
    t("product.filterAll"),
    tr("In stock", "有货"),
    tr("Low stock", "低库存"),
    tr("Out of stock", "缺货"),
    tr("Not linked", "未关联"),
  ];
  const visible = rows.filter(
    (r) =>
      (!filter || level(r) === filter) &&
      (r.title + " " + r.sku).toLowerCase().includes(search.toLowerCase()),
  );
  const changed = rows.filter((r) => edits[r.id] !== undefined && edits[r.id] !== r.stock);
  async function refresh() {
    setBusy(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw Error();
      setData(await res.json());
      setEdits({});
    } catch {
      setData(undefined);
      toast.error(t("portal.unavailable"));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  async function save(values: Record<string, number>) {
    const changed = rows.filter((r) => values[r.id] !== undefined && values[r.id] !== r.stock);
    if (!changed.length) {
      toast.info(tr("No stock changes", "没有库存变化"));
      return;
    }
    setBusy(true);
    const errors: string[] = [];
    try {
      for (let i = 0; i < changed.length; i += 10) {
        const changes = changed
          .slice(i, i + 10)
          .map((r) => ({
            id: r.id,
            productId: r.productId,
            item: r.item,
            before: r.stock,
            stock: values[r.id],
          }));
        const res = await fetch(url, {
          method: "POST",
          body: JSON.stringify({ location: data?.location.locationId, changes }),
        });
        if (!res.ok) throw Error();
        errors.push(...(await res.json()).failed);
      }
      if (errors.length)
        toast.error(
          tr("Check stock before retrying: ", "请核对库存后重试：") +
            changed
              .filter((r) => errors.includes(r.id))
              .map((r) => r.sku || r.title)
              .join(", "),
        );
      else toast.success(tr("Inventory updated", "已更新库存"));
    } catch {
      toast.error(t("portal.unavailable"));
    } finally {
      await refresh();
    }
  }
  const heads = ["SKU", "Product", "Available", "New Stock", "Inventory ID", "Location"];
  async function load(file: File) {
    setBusy(true);
    try {
      const [header, ...values] = await readSheet(file);
      if (header.join() !== heads.join()) throw Error("Invalid columns");
      const draft: Record<string, number> = {};
      for (const [i, [sku, , before, next, id, loc]] of values.entries()) {
        if (!next) continue;
        const row = rows.find((r) => r.item === id && r.sku === sku);
        if (
          !row ||
          row.stock === null ||
          String(row.stock) !== before ||
          loc !== data?.location.locationId ||
          !/^\d+$/.test(next) ||
          Number(next) > 2147483647 ||
          draft[row.id] !== undefined
        )
          throw Error("Check row " + (i + 2));
        draft[row.id] = Number(next);
      }
      await save(draft);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto flex items-center gap-2 break-all font-medium">
          <MapPin size={16} />
          {data?.location.name || data?.location.locationId}
        </strong>
        <button
          className={button}
          title={tr("Refresh", "刷新")}
          aria-label={tr("Refresh", "刷新")}
          onClick={refresh}
        >
          <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
        </button>
        <button
          className={button}
          onClick={() =>
            download("Inventory", [
              heads,
              ...visible
                .filter((r) => r.stock !== null)
                .map((r) => [r.sku, r.title, r.stock!, "", r.item, data!.location.locationId]),
            ])
          }
        >
          <Download size={15} /> {tr("Export Excel", "导出 Excel")}
        </button>
        <label className={button + (changed.length || !data ? " opacity-50" : " cursor-pointer")}>
          <Upload size={15} /> {tr("Import Excel", "导入 Excel")}
          <input
            disabled={!!changed.length || !data}
            hidden
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              if (e.target.files?.[0]) void load(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </label>
        {changed.length > 0 && (
          <button
            className="flex items-center gap-2 rounded-lg bg-neutral-800 px-3 py-1.5 text-white"
            onClick={() => save(edits)}
          >
            <Check size={16} />
            {tr("Save edits", "保存修改")} ({changed.length})
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {labels.map((l, i) => (
          <button
            key={i}
            onClick={() => setFilter(i)}
            aria-pressed={filter === i}
            className={button + " aria-pressed:bg-neutral-200 aria-pressed:text-neutral-950"}
          >
            {l}{" "}
            <span className="text-xs tabular-nums text-neutral-600">
              {i ? rows.filter((r) => level(r) === i).length : rows.length}
            </span>
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-600">
        {tr(
          "Import applies New Stock to Shopify immediately. Blank cells are skipped.",
          "导入后会立即将 New Stock 同步至 Shopify，留空的行不会更新。",
        )}
      </p>
      <label className="flex h-10 items-center gap-2 rounded-full border border-line px-4 text-neutral-500 shadow-sm focus-within:ring-1 focus-within:ring-neutral-500">
        <Search size={17} aria-hidden />
        <input
          aria-label={tr("Product or SKU", "搜索产品或 SKU")}
          type="search"
          placeholder={tr("Product or SKU", "搜索产品或 SKU")}
          className="min-w-0 flex-1 text-sm! text-neutral-900 outline-none"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-separate border-spacing-0 whitespace-nowrap text-left text-neutral-900">
          <thead className="text-[13px] text-neutral-600">
            <tr>
              {[
                t("nav.products"),
                "SKU",
                tr("Available", "可售库存"),
                tr("New stock", "新库存"),
                t("product.status"),
              ].map((h) => (
                <th
                  className="bg-neutral-100 px-3 py-2 font-medium first:rounded-l-lg last:rounded-r-lg"
                  key={h}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-neutral-100 [&_td]:px-3 [&_td]:py-2">
            {visible.map((r) => (
              <tr key={r.id} className="hover:bg-neutral-50">
                <td className="max-w-md whitespace-normal break-words font-medium">{r.title}</td>
                <td className="tabular-nums">{r.sku}</td>
                <td className="tabular-nums">{r.stock ?? "-"}</td>
                <td className="tabular-nums">
                  {r.stock !== null && (
                    <>
                      <input
                        aria-label={r.title}
                        type="number"
                        min="0"
                        className="w-24 rounded-lg border border-line px-2 py-1.5 text-right tabular-nums focus-ring"
                        value={edits[r.id] ?? ""}
                        onChange={(e) => {
                          const next = { ...edits };
                          if (!e.target.value) delete next[r.id];
                          else if (e.target.validity.valid && Number(e.target.value) <= 2147483647)
                            next[r.id] = Number(e.target.value);
                          setEdits(next);
                        }}
                      />
                      <button
                        className="ml-2 text-xs! text-neutral-600 hover:underline"
                        onClick={() => setEdits({ ...edits, [r.id]: 0 })}
                      >
                        {tr("Set to 0", "置零")}
                      </button>
                    </>
                  )}
                </td>
                <td>
                  <span
                    className={
                      "rounded-md px-2 py-1 text-xs font-medium " +
                      [
                        "",
                        "bg-lime-200 text-green-950",
                        "bg-amber-100 text-amber-900",
                        "bg-red-100 text-red-800",
                        "bg-neutral-100 text-neutral-600",
                      ][level(r)]
                    }
                  >
                    {labels[level(r)]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <p className="p-6 text-center">
            {busy ? "…" : data ? tr("No matching items", "没有匹配的商品") : t("portal.unavailable")}
          </p>
        )}
      </div>
      <details>
        <summary className="cursor-pointer py-2 font-medium">
          <History className="mr-2 inline" size={16} />
          {tr("Recent changes", "最近库存变更")}
        </summary>
        {data?.history?.map((h) => (
          <p className="border-b py-2" key={h.created_at}>
            {new Date(h.created_at).toLocaleString(language)} · {h.metadata.sku || h.metadata.title} ·{" "}
            {h.metadata.before} → {h.metadata.stock}
          </p>
        ))}
      </details>
    </fieldset>
  );
}
