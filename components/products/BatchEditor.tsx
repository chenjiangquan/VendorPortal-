"use client";
import { useEffect, useRef, useState } from "react";
import { SheetColumns } from "./SheetColumns";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, Undo2, Redo2, Package } from "lucide-react";
import { control, primary, send } from "./DeliveryTemplates";
import { currencies, enabledMarkets, shippingFor, priceKey, type Settings } from "@/lib/market-pricing";
import { lines, adjust, delivered, changeSchema, plan, type Product, type Change } from "@/lib/product-batch";

type Data = {
  selected: Product[];
  settings: Settings;
  currency: string;
  stocks: Record<string, number | null>;
};
type Grid = Record<string, Record<string, string>>;
export function BatchEditor({ ids, returnTo }: { ids: string[]; returnTo: string }) {
  const [data, set] = useState<Data>();
  const router = useRouter();
  const leaving = useRef(false);
  function close(batch?: string) {
    leaving.current = true;
    router.replace(returnTo + (batch ? (returnTo.includes("?") ? "&" : "?") + "batch=" + batch : ""));
  }
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false);
  const zh = useI18n().language === "zh";
  useEffect(() => {
    let active = true;
    send({ action: "load", ids })
      .then((result) => {
        if (active) set(result);
      })
      .catch((e) => {
        if (!active) return;
        toast.error(String(e));
        close();
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty && !busy) return;
    function unload(e: BeforeUnloadEvent) {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty, busy]);
  function cancel() {
    if (!busy && (!dirty || confirm(zh ? "放弃未保存的更改？" : "Discard changes?"))) close();
  }
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-white text-sm text-ink">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button
          className={control}
          disabled={busy}
          onClick={cancel}
          aria-label={zh ? "返回产品" : "Back to products"}
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-semibold">
          {zh ? "批量编辑" : "Bulk edit"} · {ids.length} {zh ? "件产品" : "products"}
        </h1>
        {dirty && <span className="text-xs text-amber-800">{zh ? "未保存" : "Unsaved"}</span>}
      </header>
      {data ? (
        <Sheet data={data} mark={mark} finish={close} busy={busy} wait={wait} />
      ) : (
        <p className="p-4">{zh ? "加载中…" : "Loading…"}</p>
      )}
    </main>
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
  const { selected, settings, stocks } = data;
  const managed = selected.every((p) => !!p.market_pricing),
    legacy = selected.every((p) => !p.market_pricing);
  const codes = enabledMarkets(settings);
  const [country, choose] = useState(codes[0] ?? ""),
    [action, setAction] = useState("edit");
  const [grid, update] = useState<Grid>({}),
    [mode, method] = useState("set"),
    [chosen, select] = useState(""),
    [amount, fill] = useState("");
  const undo = useRef<Grid[]>([]),
    redo = useRef<Grid[]>([]);
  function set(next: Grid) {
    undo.current.push(grid);
    if (undo.current.length > 60) undo.current.shift();
    redo.current = [];
    update(next);
  }
  function step(back: boolean) {
    const next = (back ? undo : redo).current.pop();
    if (!next) return;
    (back ? redo : undo).current.push(grid);
    update(next);
    fail("");
  }
  const [skus, setSkus] = useState<Record<string, string>>({}),
    [descriptions, describe] = useState<Record<string, string>>({});
  const [compare, both] = useState(false),
    [tail, end] = useState(false),
    [error, fail] = useState("");
  const markets = managed ? codes : legacy ? [""] : [];
  const labels = {
    price: zh ? "售价" : "Price",
    compare: zh ? "折扣前价格" : "Compare at",
    shipping: zh ? "单件运费" : "Delivery",
    total: zh ? "含运售价" : "Delivered",
    stock: zh ? "库存" : "Stock",
  };
  const fields = legacy
    ? (["price", "compare"] as const)
    : (["price", "compare", "shipping", "total"] as const);
  const titles: Record<string, string> = {};
  const symbols: Record<string, string> = {};
  for (const code of markets) {
    const currency = code ? currencies[code] : data.currency;
    const symbol = currency
      ? (new Intl.NumberFormat(language, { style: "currency", currency, currencyDisplay: "narrowSymbol" })
          .formatToParts(0)
          .find((part) => part.type === "currency")?.value ?? currency)
      : "";
    for (const field of fields) {
      const k = code + ":" + field;
      titles[k] = [code && names.of(code), labels[field], currency].filter(Boolean).join(" ");
      symbols[k] = symbol;
    }
  }
  titles.stock = labels.stock;
  const [shown, show] = useState(() =>
    Object.keys(titles).filter(
      (k) => k === "stock" || k.startsWith(markets[0] + ":") || k === markets[1] + ":price",
    ),
  );
  const visible = Object.keys(titles).filter((k) => shown.includes(k));
  const columns = visible.filter((k) => !k.endsWith(":total"));
  const column = columns.includes(chosen) ? chosen : columns[0];
  const field = column?.split(":").pop();
  const symbol = symbols[column];
  function target(key: string) {
    select(key);
    method("set");
    both(false);
    end(false);
    fill("");
  }
  const rows = selected.flatMap((p) =>
    lines(p).map((row) => {
      const old: Record<string, string> = { stock: String(stocks[row.id] ?? "") };
      const values: Record<string, string> = { stock: grid[row.id]?.stock ?? old.stock };
      for (const code of markets) {
        const item = p.market_pricing?.[code]?.items[priceKey(row)];
        const price = code + ":price",
          compare = code + ":compare",
          shipping = code + ":shipping";
        old[price] = managed ? (item?.price ?? "") : String(row.price ?? "");
        old[compare] = managed ? (item?.compare ?? "") : String(row.compare_at_price ?? "");
        values[price] = grid[row.id]?.[price] ?? old[price];
        values[compare] = grid[row.id]?.[compare] ?? old[compare];
        if (code) {
          old[shipping] = item?.shipping ?? shippingFor(settings[code], values[price]);
          values[shipping] = grid[row.id]?.[shipping] ?? old[shipping];
          values[code + ":total"] = delivered({ price: values[price], shipping: values[shipping] });
        }
      }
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
    undo.current = [];
    redo.current = [];
    update({});
    setSkus({});
    describe({});
    fn();

    fail("");
  }
  function put(next: Grid, i: number, col: string, value: string) {
    const entry = rows[i];
    if (!entry || !col) return;
    if (col === "stock" && stocks[entry.row.id] == null) return;
    for (const r of col.endsWith(":shipping") ? rows.filter((x) => x.p.id === entry.p.id) : [entry]) {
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
        if (field === "price" && mode !== "set" && compare && r.values[column.replace(":price", ":compare")])
          put(
            next,
            i,
            column.replace(":price", ":compare"),
            adjust(r.values[column.replace(":price", ":compare")], mode, amount, tail),
          );
      });
      set(next);
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  function changes() {
    const out: Change[] = [];
    for (const p of selected) {
      const c: Change = { id: p.id, version: p.updated_at, rows: [] };
      if (action === "pause" || action === "resume") {
        if (p.vendor_paused === (action === "pause")) continue;
        c.pause = action === "pause";
      } else if (action === "remove") {
        if (!p.market_pricing?.[country]) continue;
        c.country = country;
        c.remove = true;
      } else {
        const productRows = rows.filter((r) => r.p.id === p.id);
        for (const { row, values, old } of productRows) {
          const line: Change["rows"][number] = { id: row.id };
          if (values.stock !== old.stock) {
            if (!/^\d+$/.test(values.stock)) throw Error(labels.stock);
            line.stock = Number(values.stock);
            line.before = Number(old.stock);
          }
          if (legacy) {
            if (values[":price"] !== old[":price"]) line.price = values[":price"];
            if (values[":compare"] !== old[":compare"]) line.compare = values[":compare"];
          }
          if (Object.keys(line).length > 1) c.rows.push(line);
        }
        if (managed)
          for (const code of codes) {
            const edit: NonNullable<Change["markets"]>[number] = { country: code, rows: [] };
            const price = code + ":price",
              compare = code + ":compare",
              shipping = code + ":shipping";
            for (const { row, values: v, old } of productRows) {
              const line: Change["rows"][number] = { id: row.id };
              if (v[price] !== old[price]) line.price = v[price];
              if (v[compare] !== old[compare]) line.compare = v[compare];
              if (v[shipping] !== old[shipping]) edit.shipping = v[shipping];
              if (!p.market_pricing?.[code] && line.price && grid[row.id]?.[shipping] === undefined)
                line.expectedShipping = v[shipping];
              if (Object.keys(line).length > 1) edit.rows.push(line);
            }
            if (edit.rows.length || edit.shipping !== undefined) (c.markets ??= []).push(edit);
          }
        if (!c.rows.length && !c.markets) continue;
      }
      if (!changeSchema.safeParse(c).success)
        throw Error(zh ? "请检查价格、运费和库存" : "Invalid prices, delivery or stock");
      plan(p, c, settings);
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
        wait(true);
        await send({ action: "review", items });
        toast.success(zh ? "已提交审核" : "Sent for review");
        finish("");
        return;
      }
      const payload = changes();
      if (
        action !== "edit" &&
        !confirm(
          options[action] +
            " · " +
            (action === "remove" ? names.of(country) + " · " : "") +
            payload.length +
            "?",
        )
      )
        return;
      const hidden = Object.keys(titles).filter(
        (k) =>
          !shown.includes(k) &&
          rows.some((r) => grid[r.row.id]?.[k] !== undefined && r.old[k] !== r.values[k]),
      );
      if (
        hidden.length &&
        !confirm(
          (zh ? "同时保存已隐藏列的修改？" : "Also save changes to hidden columns?") +
            " " +
            hidden.map((k) => titles[k]).join(", "),
        )
      )
        return;
      wait(true);
      const result = await send({ action: "save", changes: payload });
      finish(result.batch);
    } catch (e) {
      fail(String(e));
      wait(false);
    }
  }
  const options: Record<string, string> = {
    edit: zh ? "价格、库存与新增国家" : "Prices, stock & new markets",
    ...(managed && country ? { remove: zh ? "移除销售国家" : "Remove country" } : {}),
    pause: zh ? "停售" : "Pause sales",
    resume: zh ? "恢复销售" : "Resume sales",
    review: zh ? "SKU 和描述（需审核）" : "SKU & overview (review required)",
  };
  return (
    <fieldset disabled={busy} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <select
          className={control}

          value={action}
          onChange={(e) => switchTo(() => setAction(e.target.value))}
        >
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {managed && action === "remove" && (
          <select
            className={control}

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
        <div className="ml-auto flex items-center gap-2">
          {action === "edit" && (
            <>
              <button
                className={control}
                title={zh ? "撤销" : "Undo"}
                disabled={!undo.current.length}
                onClick={() => step(true)}
              >
                <Undo2 size={16} />
              </button>
              <button
                className={control}
                title={zh ? "重做" : "Redo"}
                disabled={!redo.current.length}
                onClick={() => step(false)}
              >
                <Redo2 size={16} />
              </button>
            </>
          )}
          {action === "edit" && (
            <SheetColumns
              options={titles}
              visible={shown}
              toggle={(k) => {
                show(shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k]);
                if (column === k || !column) target("");
                else select(column);
              }}
            />
          )}
          <button className={primary} disabled={busy || (action === "edit" && !dirty)} onClick={save}>
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存" : "Save"}
          </button>
        </div>
      </div>
      {action === "edit" && columns.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          <select className={control} value={column} onChange={(e) => target(e.target.value)}>
            {columns.map((k) => (
              <option key={k} value={k}>
                {titles[k]}
              </option>
            ))}
          </select>
          <select className={control} value={mode} onChange={(e) => method(e.target.value)}>
            <option value="set">{zh ? "设为" : "Set"}</option>
            <option value="add">{zh ? "加减金额 / 数量" : "Add / subtract"}</option>
            {column !== "stock" && <option value="percent">± %</option>}
            {field === "compare" && <option value="clear">{zh ? "清除" : "Clear"}</option>}
          </select>
          {mode !== "clear" && (
            <label className={control + " inline-flex items-center gap-2 focus-within:ring-1"}>
              {column !== "stock" && mode !== "percent" && (
                <span aria-hidden className="text-slate-500">
                  {symbol}
                </span>
              )}
              <input
                type="number"
                className="w-24 outline-none"
                aria-label="Amount"
                value={amount}
                onChange={(e) => fill(e.target.value)}
              />
              {mode === "percent" && <span aria-hidden>%</span>}
            </label>
          )}
          {field === "price" && mode !== "set" && (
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
      <div className="min-h-48 flex-1 scroll-pt-12 scroll-pl-40 overflow-auto md:scroll-pl-64">
        <table className="w-full border-separate border-spacing-0 text-left text-sm tabular-nums [&_th]:border-b [&_th]:border-r [&_td]:border-b [&_td]:border-r [&_td]:border-line [&_th]:border-line">
          <thead className="sticky top-0 z-20 bg-panel text-xs">
            <tr>
              <th className="sticky left-0 bg-panel p-3 md:w-[32%]">
                {zh ? "产品 / 规格" : "Product / variant"}
              </th>
              {action === "edit" ? (
                <>
                  {visible.map((k) => (
                    <th key={k} className="whitespace-nowrap p-3 text-right">
                      {titles[k]}
                    </th>
                  ))}
                </>
              ) : (
                <th>{options[action]}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, p, old, values: v, name }, i) => (
              <tr key={row.id} className="group hover:bg-slate-50">
                <td className="sticky left-0 z-10 w-40 min-w-40 max-w-40 bg-white px-3 py-2 group-hover:bg-slate-50 md:w-auto md:min-w-64 md:max-w-xs">
                  {lines(p)[0].id === row.id && (
                    <div className="flex items-center gap-2 font-medium">
                      <Package size={15} className="shrink-0 text-slate-500" />
                      <span className="min-w-0 break-words max-md:text-xs" title={p.title}>
                        {p.title}
                      </span>
                    </div>
                  )}
                  <div className="break-words text-xs text-slate-700 md:pl-6" title={name}>
                    {[row.option1_value, row.option2_value, row.option3_value].filter(Boolean).join(" / ")}
                  </div>
                  <small className="block break-all text-slate-500 md:pl-6">{row.sku} </small>
                </td>
                {action === "edit" ? (
                  <>
                    {visible.map((k) => {
                      const j = columns.indexOf(k);
                      if (j < 0)
                        return (
                          <td
                            key={k}
                            className="min-w-36 bg-emerald-50/50 p-3 text-right font-medium text-emerald-900"
                          >
                            {v[k] ? symbols[k] + v[k] : "—"}
                          </td>
                        );
                      return (
                        <td key={k} className="min-w-36 p-0 text-right">
                          <div className="group/cell relative flex items-center px-2 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-700">
                            <label
                              className={
                                "flex flex-1 items-center gap-1 px-1 " +
                                (old[k] !== v[k] ? "!bg-emerald-50" : "")
                              }
                            >
                              {k !== "stock" && (
                                <span aria-hidden className="text-slate-500">
                                  {symbols[k]}
                                </span>
                              )}
                              <input
                                className="w-20 min-w-0 flex-1 bg-transparent py-3 text-right outline-none disabled:opacity-50"
                                disabled={k === "stock" && stocks[row.id] == null}
                                value={v[k]}
                                aria-label={name + " " + titles[k]}
                                onChange={(e) => {
                                  const n = { ...grid };
                                  put(n, i, k, e.target.value);
                                  set(n);
                                }}
                                data-cell={i + ":" + j}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing) return;
                                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                                    e.preventDefault();
                                    step(!e.shiftKey);
                                    return;
                                  }
                                  const dy =
                                    e.key === "Enter"
                                      ? e.shiftKey
                                        ? -1
                                        : 1
                                      : e.key === "ArrowUp"
                                        ? -1
                                        : e.key === "ArrowDown"
                                          ? 1
                                          : 0;
                                  const el = e.currentTarget;
                                  const dx =
                                    e.key === "ArrowLeft" && el.selectionStart === 0
                                      ? -1
                                      : e.key === "ArrowRight" && el.selectionEnd === el.value.length
                                        ? 1
                                        : 0;
                                  if (!dx && !dy) return;
                                  e.preventDefault();
                                  const next = el
                                    .closest("table")
                                    ?.querySelector<HTMLInputElement>(
                                      '[data-cell="' + (i + dy) + ":" + (j + dx) + '"]',
                                    );
                                  if (next && !next.disabled) {
                                    next.focus({ preventScroll: true });
                                    next.scrollIntoView({ block: "center", inline: "center" });
                                  }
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
                            </label>
                            {i < rows.length - 1 && (
                              <button
                                tabIndex={-1}
                                className="absolute left-7 text-slate-500 hover:text-emerald-800 md:opacity-0 md:group-hover/cell:opacity-100 md:group-focus-within/cell:opacity-100"
                                title={
                                  k.endsWith(":shipping")
                                    ? zh
                                      ? "向下填充运费（同一商品全部规格共用）"
                                      : "Fill down delivery for all variants of affected products"
                                    : zh
                                      ? `将${titles[k]}填充到下方所有行`
                                      : `Fill ${titles[k]} into all rows below`
                                }
                                onClick={() => {
                                  const n = { ...grid };
                                  for (let x = i + 1; x < rows.length; x++) put(n, x, k, v[k]);
                                  set(n);
                                }}
                              >
                                <ArrowDown size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </>
                ) : (
                  <td className="p-2">
                    {action === "review" ? (
                      <div className="flex flex-wrap gap-2">
                        <input
                          className={control}
                          placeholder="SKU"

                          value={skus[row.id] ?? row.sku ?? ""}
                          onChange={(e) => setSkus({ ...skus, [row.id]: e.target.value })}
                        />
                        {row.id === lines(p)[0].id && (
                          <textarea
                            className={control + " flex-1"}

                            placeholder={zh ? "产品描述" : "Overview"}
                            value={descriptions[p.id] ?? p.description_data?.overview?.join("\n") ?? ""}
                            onChange={(e) => describe({ ...descriptions, [p.id]: e.target.value })}
                          />
                        )}
                      </div>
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
      <footer className="border-t border-line bg-panel px-4 py-2 text-xs text-slate-600">
        {rows.length} {zh ? "行" : "rows"}
      </footer>
    </fieldset>
  );
}
