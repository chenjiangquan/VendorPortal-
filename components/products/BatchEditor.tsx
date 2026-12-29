"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { ArrowDownToLine, X } from "lucide-react";
import { control, primary, send } from "./DeliveryTemplates";
import { currencies, enabledMarkets, priceKey, type Settings } from "@/lib/market-pricing";
import {
  lines,
  adjust,
  delivered,
  changeSchema,
  plan,
  type Product,
  type Template,
  type Change,
} from "@/lib/product-batch";

type Data = {
  selected: Product[];
  list: Template[];
  settings: Settings;
  currency: string;
  stocks: Record<string, number | null>;
};
type Cell = "price" | "compare" | "shipping" | "stock";
type Grid = Record<string, Partial<Record<Cell, string>>>;
export function BatchEditor({ ids, close }: { ids: string[]; close: (batch?: string) => void }) {
  const [data, set] = useState<Data>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false);
  const zh = useI18n().language === "zh";
  useEffect(() => {
    dialog.current?.showModal();
    send({ action: "load", ids })
      .then(set)
      .catch((e) => {
        toast.error(String(e));
        close();
      });
  }, []);
  useEffect(() => {
    if (!dirty) return;
    function unload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
  function cancel() {
    if (!busy && (!dirty || confirm(zh ? "放弃未保存的更改？" : "Discard changes?"))) close();
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      className="m-auto max-h-[92dvh] w-[96vw] max-w-6xl rounded-lg p-5 text-sm text-ink backdrop:bg-black/40"
    >
      <header className="mb-4 flex justify-between">
        <strong>
          {zh ? "批量编辑" : "Bulk edit"} ({ids.length})
        </strong>
        <button disabled={busy} onClick={cancel} aria-label="Close">
          <X size={18} />
        </button>
      </header>
      {data ? <Sheet data={data} mark={mark} finish={close} busy={busy} wait={wait} /> : <p>Loading…</p>}
    </dialog>
  );
}
function Sheet({
  data,
  mark,
  finish,
  busy,
  wait,
}: {
  data: Data;
  mark: (d: boolean) => void;
  finish: (b: string) => void;
  busy: boolean;
  wait: (v: boolean) => void;
}) {
  const { language } = useI18n(),
    zh = language === "zh",
    names = new Intl.DisplayNames(language, { type: "region" });
  const { selected, settings, list, stocks } = data;
  const managed = selected.every((p) => !!p.market_pricing),
    legacy = selected.every((p) => !p.market_pricing);
  const codes = enabledMarkets(settings);
  const [country, choose] = useState(codes[0] ?? ""),
    [action, setAction] = useState("edit"),
    [template, setTemplate] = useState(list[0]?.id ?? "");
  const [grid, set] = useState<Grid>({}),
    [mode, method] = useState("set"),
    [column, select] = useState<Cell>(legacy || (managed && country) ? "price" : "stock"),
    [amount, fill] = useState("");
  const [skus, setSkus] = useState<Record<string, string>>({}),
    [descriptions, describe] = useState<Record<string, string>>({});
  const [compare, both] = useState(false),
    [tail, end] = useState(false),
    [preview, review] = useState(false),
    [error, fail] = useState("");
  const currency = managed ? currencies[country] : data.currency;
  const columns: Cell[] =
    managed && country
      ? ["price", "compare", "shipping", "stock"]
      : legacy
        ? ["price", "compare", "stock"]
        : ["stock"];
  const labels = {
    price: zh ? "售价" : "Price",
    compare: zh ? "折扣前价格" : "Compare at",
    shipping: zh ? "单件运费" : "Delivery",
    stock: zh ? "库存" : "Stock",
  };
  const rows = selected.flatMap((p) =>
    lines(p).map((row) => {
      const item = p.market_pricing?.[country]?.items[priceKey(row)];
      const old = {
        price: managed ? (item?.price ?? "") : String(row.price ?? ""),
        compare: managed ? (item?.compare ?? "") : String(row.compare_at_price ?? ""),
        stock: String(stocks[row.id] ?? ""),
        shipping: item?.shipping ?? settings[country]?.shipping ?? "",
      };
      const values = { ...old, ...grid[row.id] };
      return {
        p,
        row,
        old,
        values,
        name: [p.title, row.option1_value, row.option2_value, row.option3_value].filter(Boolean).join(" · "),
      };
    }),
  );
  const dirty = Object.keys(grid).length + Object.keys(skus).length + Object.keys(descriptions).length > 0;
  useEffect(() => mark(dirty || action !== "edit"), [dirty, action, mark]);
  function switchTo(fn: () => void) {
    if (dirty && !confirm(zh ? "切换会清除未保存的修改，继续？" : "Discard edits and switch?")) return;
    set({});
    setSkus({});
    describe({});
    fn();
    review(false);
    fail("");
  }
  function put(next: Grid, i: number, col: Cell, value: string) {
    const entry = rows[i];
    if (!entry || !col) return;
    if (col === "stock" && stocks[entry.row.id] == null) return;
    for (const r of col === "shipping" ? rows.filter((x) => x.p.id === entry.p.id) : [entry]) {
      next[r.row.id] = { ...next[r.row.id], [col]: value.trim() };
    }
  }
  function apply() {
    const next = { ...grid };
    try {
      rows.forEach((r, i) => {
        if (column === "stock" && stocks[r.row.id] == null) return;
        put(
          next,
          i,
          column,
          mode === "clear"
            ? ""
            : adjust(r.values[column], mode, amount, tail && column !== "stock").replace(/\.00$/, ""),
        );
        if (column === "price" && mode !== "set" && compare && r.values.compare)
          put(next, i, "compare", adjust(r.values.compare, mode, amount, tail));
      });
      set(next);
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  const t = list.find((t) => t.id === template);
  function changes() {
    const out: Change[] = [];
    for (const p of selected) {
      const c: Change = { id: p.id, version: p.updated_at, rows: [] };
      if (action === "pause" || action === "resume") {
        if (p.vendor_paused === (action === "pause")) continue;
        c.pause = action === "pause";
      } else if (action === "template") {
        c.template = template;
        c.revision = t?.revision;
      } else if (action === "remove") {
        if (!p.market_pricing?.[country]) continue;
        c.country = country;
        c.remove = true;
      } else {
        for (const r of rows.filter((x) => x.p.id === p.id)) {
          const { values: v, old } = r;
          const line: Change["rows"][number] = { id: r.row.id };
          if (v.price !== old.price) line.price = v.price;
          if (v.compare !== old.compare) line.compare = v.compare;
          if (managed && v.shipping !== old.shipping) c.shipping = v.shipping;
          if (v.stock !== old.stock) {
            if (!/^\d+$/.test(v.stock)) throw Error(labels.stock);
            line.stock = Number(v.stock);
            line.before = Number(old.stock);
          }
          if (Object.keys(line).length > 1) c.rows.push(line);
        }
        if (!c.rows.length && c.shipping === undefined) continue;
        if (
          managed &&
          (c.shipping !== undefined || c.rows.some((x) => x.price !== undefined || x.compare !== undefined))
        ) {
          c.country = country;
          if (!p.market_pricing?.[country]) c.shipping ??= settings[country].shipping;
        }
      }
      if (!changeSchema.safeParse(c).success)
        throw Error(zh ? "请检查价格、运费和库存" : "Invalid prices, delivery or stock");
      plan(p, c, settings, t);
      out.push(c);
    }
    if (!out.length) throw Error(zh ? "没有可保存的更改" : "No changes");
    return out;
  }
  async function save() {
    try {
      if (action === "review") {
        const items = selected
          .map((p) => ({
            id: p.id,
            version: p.updated_at,
            overview: descriptions[p.id],
            skus: Object.fromEntries(
              lines(p)
                .filter((r) => r.id in skus)
                .map((r) => [r.id, skus[r.id]]),
            ),
          }))
          .filter((x) => x.overview !== undefined || Object.keys(x.skus).length);
        if (!items.length) throw Error(zh ? "没有修改" : "No changes");
        if (!preview) {
          review(true);
          return;
        }
        wait(true);
        await send({ action: "review", items });
        toast.success(zh ? "已提交审核" : "Sent for review");
        finish("");
        return;
      }
      const payload = changes();
      if (!preview) {
        review(true);
        fail("");
        return;
      }
      wait(true);
      const result = await send({ action: "save", changes: payload });
      finish(result.batch);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  const options: Record<string, string> = {
    edit: zh ? "价格、库存与新增国家" : "Prices, stock & new markets",
    ...(managed && country
      ? { template: zh ? "应用运费模板" : "Apply template", remove: zh ? "移除销售国家" : "Remove country" }
      : {}),
    pause: zh ? "停售" : "Pause sales",
    resume: zh ? "恢复销售" : "Resume sales",
    review: zh ? "SKU 和描述（需审核）" : "SKU & overview (review required)",
  };
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={control}
          disabled={preview}
          value={action}
          onChange={(e) => switchTo(() => setAction(e.target.value))}
        >
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {managed && ["edit", "remove"].includes(action) && (
          <select
            className={control}
            disabled={preview}
            value={country}
            onChange={(e) => switchTo(() => choose(e.target.value))}
          >
            {codes.map((k) => (
              <option key={k} value={k}>
                {names.of(k)} · {currencies[k]}
              </option>
            ))}
          </select>
        )}
        {action === "template" && (
          <select
            className={control}
            disabled={preview}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          >
            <option value="">{zh ? "选择模板" : "Select template"}</option>
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {action === "edit" && !preview && (
        <div className="flex flex-wrap items-center gap-2 bg-panel p-3">
          <select
            className={control}
            value={column}
            onChange={(e) => {
              select(e.target.value as Cell);
              method("set");
              both(false);
              end(false);
            }}
          >
            {columns.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
          <select className={control} value={mode} onChange={(e) => method(e.target.value)}>
            <option value="set">{zh ? "设为" : "Set"}</option>
            <option value="add">{zh ? "加减金额 / 数量" : "Add / subtract"}</option>
            {column !== "stock" && <option value="percent">± %</option>}
            {column === "compare" && <option value="clear">{zh ? "清除" : "Clear"}</option>}
          </select>
          {mode !== "clear" && (
            <input
              type="number"
              className={control + " w-28"}
              aria-label="Amount"
              value={amount}
              onChange={(e) => fill(e.target.value)}
            />
          )}
          {column === "price" && mode !== "set" && (
            <label>
              <input type="checkbox" checked={compare} onChange={(e) => both(e.target.checked)} />{" "}
              {labels.compare}
            </label>
          )}
          {column !== "stock" && (
            <label>
              <input type="checkbox" checked={tail} onChange={(e) => end(e.target.checked)} /> .99
            </label>
          )}
          <button className={control} onClick={apply}>
            {zh ? "应用到全部" : "Apply to all"}
          </button>
        </div>
      )}
      <div className="max-h-[50vh] overflow-auto rounded-md border border-line">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-panel text-xs">
            <tr>
              <th className="p-3">{zh ? "产品 / 规格" : "Product / variant"}</th>
              {action === "edit" ? (
                <>
                  {columns.map((k) => (
                    <th key={k} className="p-2">
                      {labels[k]} {k !== "stock" && currency}
                    </th>
                  ))}
                  {managed && <th className="p-2">{zh ? "含运费价" : "Delivered"}</th>}
                </>
              ) : (
                <th>{options[action]}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, p, old, values: v, name }, i) => (
              <tr key={row.id} className="border-t border-line">
                <td className="min-w-44 p-3">
                  {name}
                  <small className="block text-slate-500">
                    {row.sku}{" "}
                    {managed &&
                      !p.market_pricing?.[country] &&
                      action === "edit" &&
                      (zh ? "填价后新增国家" : "New market if priced")}
                  </small>
                </td>
                {action === "edit" ? (
                  <>
                    {columns.map((k, j) => (
                      <td key={k} className="p-2">
                        {preview ? (
                          v[k] !== old[k] ? (
                            <strong className="text-emerald-800">
                              {old[k] || "∅"} → {v[k] || "∅"}
                            </strong>
                          ) : (
                            v[k]
                          )
                        ) : (
                          <div className="flex items-center">
                            <input
                              className={control + " w-28 " + (old[k] !== v[k] ? "!bg-emerald-50" : "")}
                              disabled={k === "stock" && stocks[row.id] == null}
                              value={v[k]}
                              aria-label={name + " " + labels[k]}
                              onChange={(e) => {
                                const n = { ...grid };
                                put(n, i, k, e.target.value);
                                set(n);
                              }}
                              onPaste={(e) => {
                                const text = e.clipboardData.getData("text");
                                if (!/[\t\n]/.test(text)) return;
                                e.preventDefault();
                                const n = { ...grid };
                                text
                                  .trimEnd()
                                  .split(/\r?\n/)
                                  .forEach((line, x) =>
                                    line
                                      .split("\t")
                                      .forEach((value, y) => put(n, i + x, columns[j + y], value)),
                                  );
                                set(n);
                              }}
                            />
                            {i < rows.length - 1 && (
                              <button
                                title={zh ? "向下填充" : "Fill down"}
                                onClick={() => {
                                  const n = { ...grid };
                                  for (let x = i + 1; x < rows.length; x++) put(n, x, k, v[k]);
                                  set(n);
                                }}
                              >
                                <ArrowDownToLine size={15} />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    ))}
                    {managed && <td className="p-2">{delivered(v)}</td>}
                  </>
                ) : (
                  <td className="p-2">
                    {action === "review" ? (
                      <div className="flex flex-wrap gap-2">
                        <input
                          className={control}
                          placeholder="SKU"
                          readOnly={preview}
                          value={skus[row.id] ?? row.sku ?? ""}
                          onChange={(e) => setSkus({ ...skus, [row.id]: e.target.value })}
                        />
                        {row.id === lines(p)[0].id && (
                          <textarea
                            className={control + " flex-1"}
                            readOnly={preview}
                            placeholder={zh ? "产品描述" : "Overview"}
                            value={descriptions[p.id] ?? p.description_data?.overview?.join("\n") ?? ""}
                            onChange={(e) => describe({ ...descriptions, [p.id]: e.target.value })}
                          />
                        )}
                      </div>
                    ) : action === "template" ? (
                      Object.entries(p.market_pricing ?? {})
                        .filter(([k]) => settings[k]?.enabled)
                        .map(([k, m]) => (
                          <div key={k}>
                            {k} {m.items[priceKey(row)]?.shipping} → {t?.rates[k] ?? "?"} {m.currency}
                          </div>
                        ))
                    ) : action === "remove" ? (
                      p.market_pricing?.[country] ? (
                        country
                      ) : (
                        "-"
                      )
                    ) : p.vendor_paused === (action === "pause") ? (
                      "-"
                    ) : (
                      options[action]
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {preview && (
          <button className={control} onClick={() => review(false)}>
            {zh ? "返回" : "Back"}
          </button>
        )}
        <button className={primary} disabled={action === "template" && !t} onClick={save}>
          {preview ? (zh ? "确认修改" : "Confirm changes") : zh ? "预览修改" : "Preview changes"}
        </button>
      </div>
    </fieldset>
  );
}
