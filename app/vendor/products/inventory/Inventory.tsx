"use client";
import { useEffect, useState } from "react";
import { RefreshCw, Check } from "lucide-react";
import { toast } from "sonner";
import { download, readSheet } from "@/lib/workbook";
import { useI18n } from "@/lib/i18n";

type Row = { id: string; productId: string; title: string; sku: string; item: string; stock: number | null };
type Data = {
  location: { locationId: string; name: string };
  rows: Row[];
  history: { created_at: string; metadata: Row & { before: number } }[];
};
const button = "rounded-md border border-line bg-white px-3 py-2 text-sm hover:bg-panel disabled:opacity-50";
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
      (!filter || level(r) === filter) && (r.title + " " + r.sku).toLowerCase().includes(search.toLowerCase()),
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
          .map((r) => ({ id: r.id, productId: r.productId, item: r.item, before: r.stock, stock: values[r.id] }));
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
    <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">{data?.location.name || data?.location.locationId}</strong>
        <button className={button} title="Refresh" onClick={refresh}>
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
          {tr("Export Excel", "导出 Excel")}
        </button>
        <label className={button + (changed.length || !data ? " opacity-50" : " cursor-pointer")}>
          {tr("Import Excel", "导入 Excel")}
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
            className="flex items-center gap-2 rounded-md bg-[#103f27] px-4 py-2 text-white"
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
            className={filter === i ? "rounded-md bg-ink px-3 py-2 text-white" : button}
          >
            {l} ({i ? rows.filter((r) => level(r) === i).length : rows.length})
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-600">
        {tr(
          "Import applies New Stock to Shopify immediately. Blank cells are skipped.",
          "导入后会立即将 New Stock 同步至 Shopify，留空的行不会更新。",
        )}
      </p>
      <input
        type="search"
        placeholder={tr("Product or SKU", "搜索产品或 SKU")}
        className={button + " w-full"}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="overflow-auto rounded-lg border border-line bg-white">
        <table className="w-full whitespace-nowrap text-left">
          <thead className="bg-panel">
            <tr>
              {[
                t("nav.products"),
                "SKU",
                tr("Available", "可售库存"),
                tr("New stock", "新库存"),
                t("product.status"),
              ].map((h) => (
                <th className="p-3" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="max-w-md whitespace-normal p-3">{r.title}</td>
                <td className="p-3">{r.sku}</td>
                <td className="p-3">{r.stock ?? "-"}</td>
                <td className="p-3">
                  {r.stock !== null && (
                    <>
                      <input
                        aria-label={r.title}
                        type="number"
                        min="0"
                        className={button + " w-28"}
                        value={edits[r.id] ?? ""}
                        onChange={(e) => {
                          const next = { ...edits };
                          if (!e.target.value) delete next[r.id];
                          else if (e.target.validity.valid && Number(e.target.value) <= 2147483647)
                            next[r.id] = Number(e.target.value);
                          setEdits(next);
                        }}
                      />
                      <button className="ml-2 underline" onClick={() => setEdits({ ...edits, [r.id]: 0 })}>
                        {tr("Set to 0", "置零")}
                      </button>
                    </>
                  )}
                </td>
                <td className={"p-3 " + (level(r) > 1 ? "text-red-700" : "text-emerald-800")}>
                  {labels[level(r)]}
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
        <summary className="cursor-pointer font-medium">{tr("Recent changes", "最近库存变更")}</summary>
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
