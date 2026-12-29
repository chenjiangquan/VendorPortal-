"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { currencies, total, type Settings } from "@/lib/market-pricing";
import { quotePrice, type Template, type Change } from "@/lib/product-batch";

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
  const [target, start] = useState("");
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
    target,
    start,
    status: failed ? (zh ? "加载失败" : "Load failed") : zh ? "加载中…" : "Loading…",
  };
}
const button = "rounded-md border border-line px-3 py-2 text-sm disabled:opacity-50";
const primary = button + " bg-[#103f27] text-white";
const field = button + " mt-1 block w-full bg-white";
type Props = {
  targets: string[];
  coverage: ReturnType<typeof useCoverage>;
  settings: Settings;
  close: () => void;
  submit: (changes: Change[]) => Promise<void>;
};
export function PricingDialog({ targets, coverage, settings, close, submit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { language } = useI18n(),
    zh = language === "zh",
    names = new Intl.DisplayNames(language, { type: "region" });
  const [busy, wait] = useState(false);
  const { target, start, data } = coverage;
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
        if (!busy) close();
      }}
      className="m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-auto rounded-lg p-5 text-sm text-ink backdrop:bg-black/40"
    >
      <h2 id="market-title" className="mb-2 text-lg font-semibold">
        {target
          ? (zh ? "补充报价" : "Add quotes") + " · " + names.of(target) + " · " + currencies[target]
          : zh
            ? "已开启新的销售国家"
            : "New markets enabled"}
      </h2>
      <p className="mb-4 text-slate-600">
        {zh
          ? "仅新增缺失的报价，已有报价不变。未报价的商品不会在该国销售。"
          : "Only missing quotes are added. Existing quotes stay unchanged. Unpriced products remain unavailable in this market."}
      </p>
      {target ? (
        <Editor
          key={target}
          target={target}
          settings={settings}
          busy={busy}
          close={close}
          save={async (changes) => {
            wait(true);
            try {
              await submit(changes);
              toast.success(zh ? "已加入同步队列" : "Updates queued");
              close();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Failed");
            } finally {
              wait(false);
            }
          }}
        />
      ) : (
        <>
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
        </>
      )}
    </dialog>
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
  const [items, setItems] = useState<Candidate[]>([]),
    [templates, setTemplates] = useState<Template[]>([]);
  const [status, setStatus] = useState("loading");
  const [source, choose] = useState(""),
    [method, mode] = useState(""),
    [percent, adjust] = useState("");
  const [template, pick] = useState(""),
    [query, search] = useState(""),
    [ids, select] = useState<string[]>([]);
  const [fx, setFx] = useState<{ pair: string; date: string; rate: number }>();
  const unit = currencies[target];
  useEffect(() => {
    let active = true;
    Promise.all([read(path + "?target=" + target), read("/api/vendor/batch")])
      .then(([result, list]) => {
        if (!active) return;
        setItems(result.products);
        setTemplates(list.filter((t: Template) => t.rates[target]));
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
  const action = method || (same ? "copy" : "fx");
  useEffect(() => {
    if (!base || same) return;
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
  }, [pair, base, same, unit]);
  const rate = same ? 1 : fx?.pair === pair ? fx.rate : 0;
  const t = templates.find((x) => x.id === template);
  const shipping = t ? t.rates[target] : settings[target].shipping;
  const delta = action === "percent" ? (percent.trim() ? Number(percent) : NaN) : 0;
  const visible = items.filter(
    (p) =>
      p.title.toLowerCase().includes(query.trim().toLowerCase()) &&
      p.rows.length &&
      p.rows.every((r) => Number(r.prices[from]) > 0),
  );
  const rows = visible.map((p) => ({
    ...p,
    rows: p.rows.map((r) => ({ ...r, price: quotePrice(r.prices[from], rate, delta, unit) })),
  }));
  const selected = rows.filter((p) => ids.includes(p.id));
  const valid = !!shipping && selected.length > 0 && selected.every((p) => p.rows.every((r) => !!r.price));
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
        shipping,
        template: t?.id,
        revision: t?.revision,
        rows: p.rows.map((r) => ({ id: r.id, price: r.price })),
      })),
    );
  }

  return (
    <fieldset disabled={busy} className="min-w-0">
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
      ) : !from ? (
        <p>{zh ? "暂无可用的来源报价" : "No source quotes available"}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              {zh ? "参考国家" : "Price source"}
              <select
                className={field}
                value={from}
                onChange={(e) => {
                  choose(e.target.value);
                  mode("");
                  select([]);
                }}
              >
                {sources.map((k) => (
                  <option key={k} value={k}>
                    {names.of(k)} · {currencies[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {zh ? "快速定价" : "Pricing method"}
              <select className={field} value={action} onChange={(e) => mode(e.target.value)}>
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
            <label>
              {zh ? "单件运费" : "Delivery per item"}
              <select className={field} value={template} onChange={(e) => pick(e.target.value)}>
                <option value="">
                  {zh ? "国家默认" : "Country default"} · {settings[target].shipping} {unit}
                </option>
                {templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name} · {x.rates[target]} {unit}
                  </option>
                ))}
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
          </div>
          {!same && (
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
              ? `匹配 ${rows.length} / 待报价 ${items.length}，每批最多 100 件。仅使用参考商品价，不含原运费。`
              : `${rows.length} of ${items.length} missing quotes match. Up to 100 products per batch. Source shipping excluded.`}
          </p>
          <div className="max-h-[36dvh] overflow-auto rounded-md border border-line">
            <table className="w-full text-right text-xs tabular-nums [&_td]:p-2 [&_th]:p-2">
              <thead className="sticky top-0 bg-panel">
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
                  <th>
                    {zh ? "参考价" : "Source"} ({base})
                  </th>
                  <th>
                    {zh ? "商品价" : "Price"} ({unit})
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
                    <td colSpan={5} className="text-left font-medium">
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
                      <td className="text-left">{r.label || "—"}</td>
                      <td>{r.prices[from]}</td>
                      <td>{r.price || "—"}</td>
                      <td>{shipping}</td>
                      <td className="font-semibold text-emerald-900">
                        {r.price ? total(r.price, shipping) : "—"}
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
          {zh ? "确认并同步" : "Confirm and sync"} ({selected.length})
        </button>
      </div>
    </fieldset>
  );
}
