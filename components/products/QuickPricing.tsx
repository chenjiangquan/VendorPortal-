"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { SheetColumns } from "./SheetColumns";
import { ArrowLeft, Undo2, Redo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { currencies, shippingFor, total, type Settings } from "@/lib/market-pricing";
import { quotePrice, type Change } from "@/lib/product-batch";

type Coverage = { counts: Record<string, number>; total: number; legacy: number };
type Candidate = {
  id: string;
  title: string;
  version: string;
  rows: { id: string; label: string; prices: Record<string, string> }[];
};
const path = "/api/vendor/markets/quotes";
async function read(url: string) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw Error();
  return res.json();
}
export function useCoverage() {
  const zh = useI18n().language === "zh";
  const [data, set] = useState<Coverage>();
  const [failed, fail] = useState(false);
  const router = useRouter();
  const [rev, setRev] = useState(0);
  const reload = useCallback(() => setRev((x) => x + 1), []);
  useEffect(() => {
    let active = true;
    fail(false);
    set(undefined);
    read(path)
      .then((d) => {
        if (active) set(d);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [rev]);
  return {
    data,
    reload,
    start: (code: string) => router.push("/vendor/products/bulk?country=" + code),
    status: failed ? (zh ? "加载失败" : "Load failed") : zh ? "加载中…" : "Loading…",
  };
}
const button = "rounded-md border border-line px-3 py-2 text-sm disabled:opacity-50";
const primary = button + " bg-[#103f27] text-white";
const field = button + " mt-1 block w-full bg-white";
type Props = {
  targets: string[];
  coverage: ReturnType<typeof useCoverage>;
  close: () => void;
};
export function PricingDialog({ targets, coverage, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { language } = useI18n(),
    zh = language === "zh",
    names = new Intl.DisplayNames(language, { type: "region" });
  const { start, data } = coverage;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="market-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-auto rounded-lg p-5 text-sm text-ink backdrop:bg-black/40"
    >
      <h2 id="market-title" className="mb-2 text-lg font-semibold">
        {zh ? "已开启新的销售国家" : "New markets enabled"}
      </h2>
      <p className="mb-4 text-slate-600">
        {zh
          ? "仅新增缺失的报价，已有报价不变。未报价的商品不会在该国销售。"
          : "Only missing quotes are added. Existing quotes stay unchanged. Unpriced products remain unavailable in this market."}
      </p>
      {!data && (
        <button className={button} onClick={coverage.reload}>
          {coverage.status} · {zh ? "刷新" : "Refresh"}
        </button>
      )}
      {data &&
        targets.map((code) => {
          const count = data.total - (data.counts[code] ?? 0);
          return (
            <div
              key={code}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3"
            >
              <strong>
                {names.of(code)} · {currencies[code]}
              </strong>
              <span>
                {zh ? "待报价" : "Missing"} {count} / {data.total}
              </span>
              {count > 0 && (
                <button className={primary} onClick={() => start(code)}>
                  {zh ? "立即设置价格" : "Set prices now"}
                </button>
              )}
            </div>
          );
        })}
      <div className="mt-3 text-right">
        <button className={button} onClick={close}>
          {zh ? "稍后设置" : "Set up later"}
        </button>
      </div>
    </dialog>
  );
}
export function QuoteSheet({ target, settings }: { target: string; settings: Settings }) {
  const { language } = useI18n(),
    zh = language === "zh";
  const [busy, wait] = useState(false);
  const router = useRouter();
  const close = () => router.replace("/vendor/markets");
  return (
    <main className="flex h-dvh flex-col bg-white text-sm text-ink">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button
          className={button}
          disabled={busy}
          aria-label={zh ? "返回国家和运费" : "Back to markets"}
          onClick={close}
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-semibold">
          {zh ? "产品 / 补充报价" : "Products / Add quotes"} ·{" "}
          {new Intl.DisplayNames(language, { type: "region" }).of(target)} · {currencies[target]}
        </h1>
      </header>
      <Editor
        target={target}
        settings={settings}
        busy={busy}
        close={close}
        save={async (changes) => {
          wait(true);
          try {
            const response = await fetch("/api/vendor/batch", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "save", changes }),
            });
            const result = await response.json();
            if (!response.ok) throw Error(result.error);
            toast.success(zh ? "已加入同步队列" : "Updates queued");
            router.replace("/vendor/markets?batch=" + result.batch);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Failed");
            wait(false);
          }
        }}
      />
    </main>
  );
}
function Editor({
  target,
  settings,
  busy,
  close,
  save,
}: {
  target: string;
  settings: Settings;
  busy: boolean;
  close: () => void;
  save: (changes: Change[]) => Promise<void>;
}) {
  const { language } = useI18n(),
    zh = language === "zh",
    names = new Intl.DisplayNames(language, { type: "region" });
  const [items, setItems] = useState<Candidate[]>([]);
  const [status, setStatus] = useState("loading");
  const [source, choose] = useState(""),
    [method, mode] = useState(""),
    [percent, adjust] = useState("");
  const [query, search] = useState(""),
    [ids, select] = useState<string[]>([]);
  const [fx, setFx] = useState<{ pair: string; date: string; rate: number }>();
  const unit = currencies[target];
  useEffect(() => {
    let active = true;
    read(path + "?target=" + target)
      .then((result) => {
        if (!active) return;
        setItems(result.products);
        setStatus("");
      })
      .catch(() => {
        if (active) setStatus("failed");
      });
    return () => {
      active = false;
    };
  }, [target]);
  const sources = Object.keys(currencies)
    .filter((k) => items.some((p) => p.rows.length && p.rows.every((r) => Number(r.prices[k]) > 0)))
    .sort((a, b) => Number(currencies[b] === unit) - Number(currencies[a] === unit));
  const from = source || sources[0],
    base = currencies[from],
    same = base === unit,
    pair = base + "/" + unit;
  const [hidden, hide] = useState<string[]>([]);
  const visibleSources = sources.filter((k) => !hidden.includes(k));
  const sourceTitles = Object.fromEntries(
    sources.map((k) => [k, names.of(k) + " " + (zh ? "售价" : "price") + " " + currencies[k]]),
  );
  const action = method || (same ? "copy" : "fx");
  const manual = action === "manual";
  type Prices = Record<string, string>;
  const [prices, setPrices] = useState<Prices>({});
  const undo = useRef<Prices[]>([]),
    redo = useRef<Prices[]>([]);
  function write(next: Prices) {
    undo.current.push(prices);
    if (undo.current.length > 60) undo.current.shift();
    redo.current = [];
    setPrices(next);
  }
  function step(back: boolean) {
    const previous = (back ? undo : redo).current.pop();
    if (!previous) return;
    (back ? redo : undo).current.push(prices);
    setPrices(previous);
  }
  const validPrice = (v: string) =>
    Number(v) > 0 && (unit === "JPY" ? /^\d{1,8}$/ : /^\d{1,8}(\.\d{1,2})?$/).test(v);
  useEffect(() => {
    if (!base || same || manual) return;
    let active = true;
    read("/api/vendor/markets/rate?base=" + base + "&quote=" + unit)
      .then((d) => {
        if (active) setFx({ ...d, pair });
      })
      .catch(() => {
        if (active) setFx({ rate: 0, date: "", pair });
      });
    return () => {
      active = false;
    };
  }, [pair, base, same, unit, manual]);
  const rate = same ? 1 : fx?.pair === pair ? fx.rate : 0;
  const delta = action === "percent" ? (percent.trim() ? Number(percent) : NaN) : 0;
  const visible = items.filter(
    (p) =>
      p.title.toLowerCase().includes(query.trim().toLowerCase()) &&
      p.rows.length &&
      (manual || p.rows.every((r) => Number(r.prices[from]) > 0)),
  );
  const rows = visible.map((p) => ({
    ...p,
    rows: p.rows.map((r) => {
      const price = manual
        ? validPrice(prices[r.id])
          ? prices[r.id]
          : ""
        : quotePrice(r.prices[from], rate, delta, unit);
      return { ...r, price, shipping: price ? shippingFor(settings[target], price) : "" };
    }),
  }));
  const order = rows.flatMap((p) => p.rows.map((r) => r.id));
  const selected = rows.filter((p) => ids.includes(p.id));
  const valid = selected.length > 0 && selected.every((p) => p.rows.every((r) => !!r.price && !!r.shipping));
  function confirmPrices() {
    if (
      !valid ||
      busy ||
      !confirm(
        zh
          ? `确认将 ${selected.length} 件商品的含运售价同步到${names.of(target)}？`
          : `Sync delivered prices for ${selected.length} products to ${names.of(target)}?`,
      )
    )
      return;
    void save(
      selected.map((p) => ({
        id: p.id,
        version: p.version,
        country: target,
        missingOnly: true,
        rows: p.rows.map((r) => ({ id: r.id, price: r.price, expectedShipping: r.shipping })),
      })),
    );
  }

  return (
    <fieldset
      disabled={busy}
      onKeyDown={(e) => {
        if (
          !manual ||
          !(e.ctrlKey || e.metaKey) ||
          (e.target instanceof HTMLInputElement && e.target.type === "search")
        )
          return;
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
          e.preventDefault();
          step(key === "z" && !e.shiftKey);
        }
      }}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-4"
    >
      {status ? (
        <p>
          {status === "loading"
            ? zh
              ? "加载中…"
              : "Loading…"
            : zh
              ? "加载失败，请关闭后重试"
              : "Could not load prices. Close and retry."}
        </p>
      ) : !from && !manual ? (
        <p>{zh ? "暂无可用的来源报价" : "No source quotes available"}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <p className="mr-auto py-2">
              {manual
                ? zh
                  ? "手动填写商品价，不含运费"
                  : "Enter prices excluding delivery"
                : (zh ? "参考国家" : "Price source") + " · " + names.of(from) + " (" + base + ")"}
            </p>
            {manual && (
              <>
                <button
                  className={button}
                  disabled={!undo.current.length}
                  title={zh ? "撤销" : "Undo"}
                  onClick={() => step(true)}
                >
                  <Undo2 size={16} />
                </button>
                <button
                  className={button}
                  disabled={!redo.current.length}
                  title={zh ? "重做" : "Redo"}
                  onClick={() => step(false)}
                >
                  <Redo2 size={16} />
                </button>
              </>
            )}
            <label>
              {zh ? "快速定价" : "Pricing method"}
              <select
                className={field}
                value={action}
                onChange={(e) => {
                  mode(e.target.value);
                  select([]);
                }}
              >
                <option value="manual">{zh ? "手动输入" : "Manual entry"}</option>
                <option disabled={!same} value="copy">
                  {zh ? "复制同币种商品价" : "Copy same-currency price"}
                </option>
                <option disabled={same} value="fx">
                  {zh ? "按汇率换算" : "Convert currency"}
                </option>
                <option value="percent">
                  {zh ? "按百分比调价（跨币种先换算）" : "Adjust by % after conversion"}
                </option>
              </select>
            </label>
            {action === "percent" && (
              <label>
                {zh ? "调整幅度 (%)" : "Adjustment (%)"}
                <input
                  type="number"
                  step="any"
                  className={field}
                  value={percent}
                  placeholder="10"
                  onChange={(e) => adjust(e.target.value)}
                />
              </label>
            )}
            <SheetColumns
              options={sourceTitles}
              visible={visibleSources}
              locked={from}
              toggle={(k) => hide(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k])}
            />
          </div>
          {!manual && !same && (
            <p className="mt-2 text-xs" role="status">
              {rate
                ? `Frankfurter · ${fx?.date} · 1 ${base} = ${rate} ${unit}`
                : fx?.pair === pair
                  ? zh
                    ? "汇率不可用，无法同步"
                    : "Exchange rate unavailable. Sync disabled."
                  : zh
                    ? "获取汇率中…"
                    : "Loading rate…"}
            </p>
          )}
          <input
            type="search"
            placeholder={zh ? "搜索产品" : "Search products"}
            className={field + " mt-4"}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              select([]);
            }}
          />
          <p className="my-2 text-xs text-slate-600">
            {zh
              ? `匹配 ${rows.length} / 待报价 ${items.length}，每批最多 100 件。`
              : `${rows.length} of ${items.length} missing quotes match. Up to 100 products per batch.`}
          </p>
          <div className="min-h-48 flex-1 overflow-auto border border-line">
            <table className="w-full min-w-[650px] text-right text-sm tabular-nums [&_th]:border-line [&_th]:border-r [&_th]:border-b [&_td]:border-r [&_td]:border-b [&_td]:border-line [&_td]:p-2 [&_th]:p-2">
              <thead className="sticky top-0 z-10 bg-panel">
                <tr>
                  <th className="text-left">
                    <label>
                      <input
                        type="checkbox"
                        checked={!!ids.length && ids.length === Math.min(100, rows.length)}
                        onChange={(e) => select(e.target.checked ? rows.slice(0, 100).map((p) => p.id) : [])}
                      />{" "}
                      {zh ? "产品" : "Product"}
                    </label>
                  </th>
                  {visibleSources.map((k) => (
                    <th key={k} className="whitespace-nowrap">
                      <label className="cursor-pointer">
                        <input
                          disabled={manual}
                          type="radio"
                          name="source"
                          className="accent-emerald-800"
                          checked={from === k}
                          onChange={() => {
                            choose(k);
                            mode("");
                            select([]);
                          }}
                        />{" "}
                        {sourceTitles[k]}
                      </label>
                    </th>
                  ))}
                  <th className="whitespace-nowrap">
                    {names.of(target)} {zh ? "商品价" : "Price"} ({unit})
                  </th>
                  <th>
                    {zh ? "运费" : "Delivery"} ({unit})
                  </th>
                  <th>
                    {zh ? "含运售价" : "Total"} ({unit})
                  </th>
                </tr>
              </thead>
              {rows.map((p) => (
                <tbody key={p.id} className="border-t border-line">
                  <tr>
                    <td colSpan={4 + visibleSources.length} className="bg-panel text-left font-medium">
                      <label>
                        <input
                          type="checkbox"
                          checked={ids.includes(p.id)}
                          disabled={ids.length >= 100 && !ids.includes(p.id)}
                          onChange={(e) =>
                            select(e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id))
                          }
                        />{" "}
                        {p.title}
                      </label>
                    </td>
                  </tr>
                  {p.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="sticky left-0 bg-white text-left">{r.label || "—"}</td>
                      {visibleSources.map((k) => (
                        <td key={k} className={k === from ? "bg-emerald-50/50" : ""}>
                          {r.prices[k] || "—"}
                        </td>
                      ))}
                      <td className={manual ? "p-0!" : ""}>
                        {manual ? (
                          <input
                            inputMode="decimal"
                            aria-label={[p.title, r.label, names.of(target), unit].join(" ")}
                            className="w-full min-w-28 bg-emerald-50/40 p-2 text-right tabular-nums outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-700 aria-invalid:bg-red-50"
                            value={prices[r.id] ?? ""}
                            placeholder="0"
                            aria-invalid={!!prices[r.id] && !r.price}
                            data-quote={r.id}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) =>
                              write({ ...prices, [r.id]: e.target.value.trim().replace(",", ".") })
                            }
                            onCopy={(e) => {
                              const el = e.currentTarget;
                              if (el.selectionStart === el.selectionEnd) {
                                e.preventDefault();
                                e.clipboardData.setData("text/plain", el.value);
                              }
                            }}
                            onPaste={(e) => {
                              e.preventDefault();
                              const values = e.clipboardData
                                .getData("text/plain")
                                .replace(/\r\n?/g, "\n")
                                .replace(/\n$/, "")
                                .split("\n")
                                .map((v) => v.trim().replace(",", "."));
                              const start = order.indexOf(r.id);
                              if (
                                start + values.length > order.length ||
                                values.some((v) => !validPrice(v))
                              ) {
                                toast.error(
                                  zh
                                    ? "请粘贴一列有效的正数金额，行数不能超过剩余规格。"
                                    : "Paste one column of positive prices within the remaining rows.",
                                );
                                return;
                              }
                              const next = { ...prices };
                              values.forEach((v, i) => (next[order[start + i]] = v));
                              write(next);
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing) return;
                              if (!["Enter", "ArrowDown", "ArrowUp"].includes(e.key)) return;
                              e.preventDefault();
                              const offset =
                                e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey) ? -1 : 1;
                              const id = order[order.indexOf(r.id) + offset];
                              if (id)
                                e.currentTarget
                                  .closest("table")
                                  ?.querySelector<HTMLInputElement>('[data-quote="' + id + '"]')
                                  ?.focus();
                            }}
                          />
                        ) : (
                          r.price || "—"
                        )}
                      </td>
                      <td>{r.shipping || "—"}</td>
                      <td className="font-semibold text-emerald-900">
                        {r.price ? total(r.price, r.shipping) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={button} onClick={close}>
          {zh ? "取消" : "Cancel"}
        </button>
        <button className={primary} disabled={!valid || busy} onClick={confirmPrices}>
          {zh ? "保存" : "Save"} ({selected.length})
        </button>
      </div>
    </fieldset>
  );
}
