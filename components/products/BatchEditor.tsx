"use client";
import { useEffect, useRef, useState } from "react";
import { SheetColumns } from "./SheetColumns";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { ArrowLeft, Undo2, Redo2, Package } from "lucide-react";
import { control, primary, send } from "./DeliveryTemplates";
import { currencies, enabledMarkets, shippingFor, priceKey, type Settings } from "@/lib/market-pricing";
import {
  lines,
  quotePrice,
  delivered,
  changeSchema,
  plan,
  type Product,
  type Change,
} from "@/lib/product-batch";

type Data = {
  selected: Product[];
  settings: Settings;
  currency: string;
  stocks: Record<string, number | null>;
};
type Grid = Record<string, Record<string, string>>;
export function BatchEditor({
  ids,
  returnTo,
  quote,
}: {
  ids: string[];
  returnTo: string;
  quote?: { target: string; settings: Settings };
}) {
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
    const request = quote
      ? fetch("/api/vendor/markets/quotes?target=" + quote.target, { cache: "no-store" }).then(
          async (res) => {
            if (!res.ok) throw Error(zh ? "加载报价失败" : "Could not load quotes");
            return {
              selected: (await res.json()).products,
              settings: quote.settings,
              stocks: {},
              currency: "",
            };
          },
        )
      : send({ action: "load", ids });
    request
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
          aria-label={
            quote ? (zh ? "返回国家和运费" : "Back to markets") : zh ? "返回产品" : "Back to products"
          }
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-semibold">
          {quote
            ? (zh ? "补充报价" : "Add quotes") + " · " + quote.target + " " + currencies[quote.target]
            : zh
              ? "批量编辑"
              : "Bulk edit"}{" "}
          · {data?.selected.length ?? ids.length} {zh ? "件产品" : "products"}
        </h1>
        {dirty && <span className="text-xs text-amber-800">{zh ? "未保存" : "Unsaved"}</span>}
      </header>
      {data ? (
        data.selected.length ? (
          <Sheet target={quote?.target} data={data} mark={mark} finish={close} busy={busy} wait={wait} />
        ) : (
          <p className="p-4">{zh ? "没有待补充的报价" : "No missing quotes"}</p>
        )
      ) : (
        <p className="p-4">{zh ? "加载中…" : "Loading…"}</p>
      )}
    </main>
  );
}
function Sheet({
  target,
  data,
  mark,
  finish,
  busy,
  wait,
}: {
  target?: string;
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
  const [grid, update] = useState<Grid>({});
  const undo = useRef<Grid[]>([]),
    redo = useRef<Grid[]>([]);
  function set(next: Grid) {
    fail("");
    if (target)
      check((prev) => {
        const ids = new Set(prev);
        for (const p of filtered)
          if (
            lines(p).some((r) => next[r.id]?.[quoteKey] && next[r.id]?.[quoteKey] !== grid[r.id]?.[quoteKey])
          )
            ids.add(p.id);
        return [...ids];
      });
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
  const [error, fail] = useState("");
  const sources = target
    ? Object.keys(currencies)
        .filter((k) => selected.some((p) => p.market_pricing?.[k]))
        .sort(
          (a, b) =>
            Number(currencies[b] === currencies[target]) - Number(currencies[a] === currencies[target]),
        )
    : [];
  const markets = target ? [...sources, target] : managed ? codes : legacy ? [""] : [];
  const [query, search] = useState("");
  const [checked, check] = useState<string[]>([]);
  const filtered = target
    ? selected.filter((p) => p.title.toLowerCase().includes(query.trim().toLowerCase()))
    : selected;
  const quoteKey = target + ":price";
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
      if (target && field !== "price" && (code !== target || field === "compare")) continue;
      const k = code + ":" + field;
      titles[k] = [code && names.of(code), labels[field], currency].filter(Boolean).join(" ");
      symbols[k] = symbol;
    }
  }
  if (!target) titles.stock = labels.stock;
  titles.sku = "SKU";
  const [shown, show] = useState(() =>
    Object.keys(titles).filter((k) =>
      target ? k !== "sku" : k === "stock" || k.startsWith(markets[0] + ":") || k === markets[1] + ":price",
    ),
  );
  const visible = Object.keys(titles).filter((k) => shown.includes(k));
  const columns = visible.filter((k) => (target ? k === quoteKey : !k.endsWith(":total")));
  const rows = filtered.flatMap((p) =>
    lines(p).map((row) => {
      const old: Record<string, string> = { sku: row.sku ?? "", stock: String(stocks[row.id] ?? "") };
      const values: Record<string, string> = {
        sku: grid[row.id]?.sku ?? old.sku,
        stock: grid[row.id]?.stock ?? old.stock,
      };
      for (const code of markets) {
        const item = p.market_pricing?.[code]?.items[priceKey(row)];
        const price = code + ":price",
          compare = code + ":compare",
          shipping = code + ":shipping";
        old[price] = managed ? (item?.price ?? "") : String(row.price ?? "");
        old[compare] = managed ? (item?.compare ?? "") : String(row.compare_at_price ?? "");
        values[price] = grid[row.id]?.[price] ?? old[price];
        values[compare] = grid[row.id]?.[compare] ?? old[compare];
        if (code && (!target || code === target)) {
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
  const skuDirty = rows.some((r) => r.values.sku !== r.old.sku);
  const pricingDirty = rows.some((r) =>
    Object.keys(grid[r.row.id] ?? {}).some((k) => k !== "sku" && r.values[k] !== r.old[k]),
  );
  const dirty = target ? Object.values(grid).some((r) => !!r[quoteKey]) : skuDirty || pricingDirty;
  const locked = (k: string, id: string) =>
    (k === "stock" && stocks[id] == null) || (k === "sku" ? pricingDirty : skuDirty);
  useEffect(() => mark(dirty), [mark, dirty]);
  function put(next: Grid, i: number, col: string, value: string) {
    const entry = rows[i];
    if (!entry || !col) return;
    if (col === "stock" && stocks[entry.row.id] == null) return;
    for (const r of col.endsWith(":shipping") ? rows.filter((x) => x.p.id === entry.p.id) : [entry]) {
      next[r.row.id] = { ...next[r.row.id], [col]: value.trim() };
    }
  }
  const [range, span] = useState<{ a: number; b: number; x: number; y: number }>();
  const top = range ? Math.min(range.a, range.b) : 0,
    bottom = range ? Math.max(range.a, range.b) : 0;
  const left = range ? Math.min(range.x, range.y) : 0,
    right = range ? Math.max(range.x, range.y) : 0;
  const inside = (i: number, j: number) => !!range && i >= top && i <= bottom && j >= left && j <= right;
  const multi = top !== bottom || left !== right;
  function paste(i: number, j: number, text: string) {
    const matrix = text
      .replace(/\r\n?/g, "\n")
      .replace(/\n$/, "")
      .split("\n")
      .map((r) => r.split("\t"));
    const selected = multi && inside(i, j);
    const start = selected ? top : i,
      first = selected ? left : j;
    const fill = selected && matrix.length === 1 && matrix[0].length === 1;
    const height = fill ? bottom - top + 1 : matrix.length,
      width = fill ? right - left + 1 : matrix[0].length;
    if (
      start + height > rows.length ||
      first + width > columns.length ||
      matrix.some((r) => r.length !== matrix[0].length) ||
      (selected && (height !== bottom - top + 1 || width !== right - left + 1))
    ) {
      fail(zh ? "粘贴范围与选区不匹配" : "Paste does not fit the selection");
      return;
    }
    const next = { ...grid };
    const fees = new Map<string, string>();
    for (let x = 0; x < height; x++)
      for (let y = 0; y < width; y++) {
        const key = columns[first + y],
          entry = rows[start + x],
          value = (fill ? matrix[0][0] : matrix[x][y]).trim();
        if (
          locked(key, entry.row.id) ||
          (key === "sku") !== (columns[first] === "sku") ||
          (key === "stock" && !/^\d+$/.test(value)) ||
          (key !== "stock" &&
            key !== "sku" &&
            !(key.endsWith(":compare") && !value) &&
            !/^\d{1,8}(\.\d{1,2})?$/.test(value))
        ) {
          fail(
            zh
              ? "请检查粘贴内容，SKU 需单独修改，库存须为非负整数。"
              : "Check values. Edit SKUs separately and use whole, non-negative stock.",
          );
          return;
        }
        if (key.endsWith(":shipping")) {
          const id = entry.p.id + key;
          if (fees.has(id) && fees.get(id) !== value) {
            fail(zh ? "同一产品只能设置一种运费" : "Use one delivery rate per product");
            return;
          }
          fees.set(id, value);
        }
        put(next, start + x, key, value);
      }
    set(next);
  }
  const [quick, open] = useState(false);
  const [to, destination] = useState(target ?? markets[1] ?? markets[0]);
  const [source, choose] = useState(markets[0]);
  const [mode, method] = useState(markets.length > 1 ? "auto" : "manual");
  const [amount, fill] = useState("");
  const [loading, load] = useState(false);
  const base = currencies[source],
    unit = currencies[to];
  async function apply() {
    const next = { ...grid };
    load(true);
    try {
      let rate = 1;
      if (mode !== "manual" && base !== unit) {
        const res = await fetch("/api/vendor/markets/rate?base=" + base + "&quote=" + unit);
        rate = res.ok ? (await res.json()).rate : 0;
        if (!(rate > 0)) throw Error(zh ? "汇率暂不可用" : "Rate unavailable");
      }
      const key = to + ":price";
      if (mode !== "auto" && !amount.trim()) throw Error(zh ? "请填写数值" : "Enter a value");
      const start = multi ? top : 0,
        end = multi ? bottom : rows.length - 1;
      for (let i = start; i <= end; i++) {
        if (target && checked.length && !checked.includes(rows[i].p.id)) continue;
        const value =
          mode === "manual"
            ? amount
            : quotePrice(
                rows[i].values[source + ":price"],
                rate,
                mode === "percent" ? Number(amount) : 0,
                unit,
              );
        if (
          !/^\d{1,8}(\.\d{1,2})?$/.test(value) ||
          Number(value) <= 0 ||
          (unit === "JPY" && value.includes("."))
        )
          throw Error(zh ? "请检查金额或参考国家售价" : "Check amount or source prices");
        put(next, i, key, value);
      }
      if (!shown.includes(key)) show([...shown, key]);
      span(undefined);
      set(next);
      open(false);
    } catch (e) {
      fail(String(e));
    } finally {
      load(false);
    }
  }
  function changes() {
    const out: Change[] = [];
    for (const p of selected) {
      const c: Change = { id: p.id, version: p.updated_at, rows: [] };
      if (target) {
        if (!checked.includes(p.id)) continue;
        c.country = target;
        c.missingOnly = true;
        c.rows = lines(p).map((r) => {
          const price = grid[r.id]?.[quoteKey] ?? "";
          if (!price || Number(price) <= 0)
            throw Error(p.title + (zh ? "：请补全所有规格售价" : ": Complete all prices"));
          return { id: r.id, price, expectedShipping: shippingFor(settings[target], price) };
        });
        if (!changeSchema.safeParse(c).success) throw Error(zh ? "请检查售价" : "Check prices");
        plan(p, c, settings);
        out.push(c);
        continue;
      }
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
      if (skuDirty) {
        const skus = Object.fromEntries(
          rows.filter((r) => r.old.sku !== r.values.sku).map((r) => [r.row.id, r.values.sku]),
        );
        if (Object.values(skus).some((v) => !v || v.length > 100))
          throw Error(zh ? "SKU 需填写 1 到 100 个字符" : "SKU must contain 1–100 characters");
        const items = selected
          .map((p) => ({
            id: p.id,
            version: p.updated_at,

            skus: Object.fromEntries(
              lines(p)
                .filter((r) => r.id in skus)
                .map((r) => [r.id, skus[r.id]]),
            ),
          }))
          .filter((x) => Object.keys(x.skus).length);
        if (!items.length) throw Error(zh ? "没有修改" : "No changes");
        wait(true);
        await send({ action: "review", items });
        toast.success(zh ? "已提交审核" : "Sent for review");
        finish("");
        return;
      }
      if (target && checked.length > 100)
        throw Error(zh ? "每次最多保存 100 件商品" : "Save up to 100 products at a time");
      const payload = changes();
      if (
        target &&
        !confirm(
          (zh
            ? "确认同步已勾选商品的报价？未勾选的修改不会保存。"
            : "Sync selected quotes? Unchecked edits will be discarded.") +
            " " +
            names.of(target) +
            " · " +
            payload.length,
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
  return (
    <fieldset disabled={busy || loading} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        {markets.length > 0 && (
          <button className={control} disabled={skuDirty} aria-expanded={quick} onClick={() => open(!quick)}>
            {zh ? "快速定价" : "Quick pricing"}
          </button>
        )}
        {target && (
          <input
            className={control + " min-w-0"}
            type="search"
            placeholder={zh ? "搜索产品" : "Search products"}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              span(undefined);
            }}
          />
        )}
        <div className="ml-auto flex items-center gap-2">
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
          <SheetColumns
            options={titles}
            visible={shown}
            locked={target ? quoteKey : undefined}
            toggle={(k) => {
              span(undefined);
              show(shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k]);
            }}
          />
          <button className={primary} disabled={!dirty || (!!target && !checked.length)} onClick={save}>
            {skuDirty ? (zh ? "提交审核" : "Submit for review") : zh ? "保存" : "Save"}
            {target && " (" + checked.length + ")"}
          </button>
        </div>
      </div>
      {quick && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-4 py-2">
          <label>
            {zh ? "目标售价" : "Target"}{" "}
            <select
              className={control}
              disabled={!!target}
              value={to}
              onChange={(e) => {
                destination(e.target.value);
                if (e.target.value === source) choose(to);
              }}
            >
              {markets.map((k) => (
                <option key={k} value={k}>
                  {titles[k + ":price"]}
                </option>
              ))}
            </select>
          </label>
          {mode !== "manual" && (
            <label>
              {zh ? "参考售价" : "Source"}{" "}
              <select className={control} value={source} onChange={(e) => choose(e.target.value)}>
                {markets.map((k) => (
                  <option disabled={k === to && markets.length > 1} key={k} value={k}>
                    {titles[k + ":price"]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <select
            className={control}
            value={mode}
            onChange={(e) => {
              method(e.target.value);
              fill("");
            }}
          >
            {markets.length > 1 && (
              <option value="auto">
                {base === unit
                  ? zh
                    ? "复制同币种商品价"
                    : "Copy price"
                  : zh
                    ? "按汇率换算"
                    : "Convert currency"}
              </option>
            )}
            <option value="percent">{zh ? "按百分比调价" : "Adjust by %"}</option>
            <option value="manual">{zh ? "手动输入" : "Manual entry"}</option>
          </select>
          {mode !== "auto" && (
            <label>
              <input
                type="number"
                className={control + " w-28"}
                value={amount}
                onChange={(e) => fill(e.target.value)}
              />{" "}
              {mode === "percent" ? "%" : unit || data.currency}
            </label>
          )}
          <button disabled={skuDirty} className={primary} onClick={apply}>
            {zh ? "填入" : "Fill"} {target && checked.length ? rows.filter((r,i)=>checked.includes(r.p.id)&&(!multi||(i>=top&&i<=bottom))).length : multi ? bottom - top + 1 : rows.length} {zh ? "行" : "rows"}
          </button>
        </div>
      )}
      {!target && shown.includes("sku") && (
        <p className="px-4 py-2 text-xs text-slate-600">
          {zh
            ? "SKU 修改需单独提交审核，价格和库存请分开保存。"
            : "Submit SKU edits separately for review from prices and stock."}
        </p>
      )}
      <div className="min-h-48 flex-1 scroll-pt-12 scroll-pl-40 overflow-auto md:scroll-pl-64">
        <table className="w-max table-fixed border-separate border-spacing-0 text-left text-sm tabular-nums [&_th]:border-b [&_th]:border-r [&_td]:border-b [&_td]:border-r [&_td]:border-line [&_th]:border-line">
          <thead className="sticky top-0 z-20 bg-panel text-xs">
            <tr>
              <th className="sticky left-0 bg-panel p-3 w-40 md:w-80">
                {target && (
                  <input
                    type="checkbox"
                    className="mr-2"
                    aria-label={zh ? "选择当前结果" : "Select results"}
                    checked={!!filtered.length && filtered.every((p) => checked.includes(p.id))}
                    onChange={(e) =>
                      check(
                        e.target.checked
                          ? [...new Set([...checked, ...filtered.map((p) => p.id)])].slice(0, 100)
                          : checked.filter((id) => !filtered.some((p) => p.id === id)),
                      )
                    }
                  />
                )}
                {zh ? "产品 / 规格" : "Product / variant"}
              </th>
              {visible.map((k) => (
                <th key={k} className="w-48 min-w-48 max-w-48 p-3 text-right">
                  {titles[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, p, old, values: v, name }, i) => (
              <tr key={row.id} className="group hover:bg-slate-50">
                <td className="sticky left-0 z-10 w-40 min-w-40 max-w-40 bg-white px-3 py-2 group-hover:bg-slate-50 md:w-80 md:min-w-80 md:max-w-xs">
                  {lines(p)[0].id === row.id && (
                    <div className="flex items-center gap-2 font-medium">
                      {target && (
                        <input
                          type="checkbox"
                          aria-label={p.title}
                          checked={checked.includes(p.id)}
                          onChange={(e) =>
                            check(e.target.checked ? [...checked, p.id] : checked.filter((id) => id !== p.id))
                          }
                        />
                      )}
                      <Package size={15} className="shrink-0 text-slate-500" />
                      <span className="min-w-0 break-words max-md:text-xs" title={p.title}>
                        {p.title}
                      </span>
                    </div>
                  )}
                  <div className="break-words text-xs text-slate-700 md:pl-6" title={name}>
                    {[row.option1_value, row.option2_value, row.option3_value].filter(Boolean).join(" / ")}
                  </div>
                </td>
                {visible.map((k) => {
                  const j = columns.indexOf(k);
                  if (j < 0)
                    return (
                      <td
                        key={k}
                        className="min-w-36 bg-emerald-50/50 p-3 text-right font-medium text-emerald-900"
                      >
                        {v[k] ? (symbols[k] ?? "") + v[k] : "—"}
                      </td>
                    );
                  return (
                    <td
                      key={k}
                      className={
                        "w-48 min-w-48 max-w-48 p-0 text-right " + (inside(i, j) ? "bg-emerald-100" : "")
                      }
                      onMouseEnter={(e) => {
                        if (e.buttons === 1 && range) span({ ...range, b: i, y: j });
                      }}
                    >
                      <div className="group/cell relative flex items-center px-2 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-700">
                        <label
                          className={
                            "flex flex-1 items-center gap-1 px-1 " +
                            (old[k] !== v[k] && !inside(i, j) ? "!bg-emerald-50" : "")
                          }
                        >
                          {k !== "stock" && (
                            <span aria-hidden className="text-slate-500">
                              {symbols[k]}
                            </span>
                          )}
                          <input
                            className="w-20 min-w-0 flex-1 bg-transparent py-3 text-right outline-none disabled:opacity-50"
                            disabled={locked(k, row.id)}
                            value={v[k]}
                            aria-label={name + " " + titles[k]}
                            onChange={(e) => {
                              const n = { ...grid };
                              span({ a: i, b: i, x: j, y: j });
                              put(n, i, k, e.target.value);
                              set(n);
                            }}
                            data-cell={i + ":" + j}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              if (e.shiftKey && range) {
                                e.preventDefault();
                                span({ ...range, b: i, y: j });
                                return;
                              }
                              span({ a: i, b: i, x: j, y: j });
                            }}
                            onFocus={(e) => {
                              e.currentTarget.select();
                              span({ a: i, b: i, x: j, y: j });
                            }}
                            onCopy={(e) => {
                              if (!multi && e.currentTarget.selectionStart !== e.currentTarget.selectionEnd)
                                return;
                              e.preventDefault();
                              e.clipboardData.setData(
                                "text/plain",
                                multi && inside(i, j)
                                  ? rows
                                      .slice(top, bottom + 1)
                                      .map((r) =>
                                        columns
                                          .slice(left, right + 1)
                                          .map((key) => r.values[key])
                                          .join("\t"),
                                      )
                                      .join("\n")
                                  : v[k],
                              );
                            }}
                            onPaste={(e) => {
                              e.preventDefault();
                              paste(i, j, e.clipboardData.getData("text/plain"));
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
                                e.preventDefault();
                                step(e.key.toLowerCase() === "z" && !e.shiftKey);
                                return;
                              }
                              if (e.key === "Escape") {
                                span(undefined);
                                return;
                              }
                              if (e.shiftKey && range && e.key.startsWith("Arrow")) {
                                e.preventDefault();
                                const b =
                                    range.b + Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp"),
                                  y =
                                    range.y + Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
                                if (rows[b] && columns[y]) span({ ...range, b, y });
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
                          />
                        </label>
                      </div>
                    </td>
                  );
                })}{" "}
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
