"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { enabledMarkets, currencies, type Settings, type Pricing } from "@/lib/market-pricing";
import { applyRate, type Template } from "@/lib/product-batch";
import { useCoverage, PricingDialog } from "./QuickPricing";
import { MarketSettings } from "./MarketPricing";
import { Copy, Trash2 } from "lucide-react";

export const control = "rounded-md border border-line bg-white px-3 py-2 text-sm disabled:opacity-50";
export const primary = "rounded-md bg-[#103f27] px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
export async function send(body: unknown) {
  const res = await fetch("/api/vendor/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
export function Progress({ batch, onDone }: { batch: string; onDone?:()=>void }) {
  const router = useRouter(),
    zh = useI18n().language === "zh";
  const [states, change] = useState<string[]>([]);
  const [current, select] = useState(batch);
  useEffect(() => {
    if (!batch)
      fetch("/api/vendor/batch?batch=latest")
        .then((r) => r.json())
        .then((data) => select(data.batch ?? ""))
        .catch(() => {});
  }, [batch]);
  useEffect(() => {
    if (!current) return;
    let stop = false;
    let pending = !!batch;
    async function poll() {
      const res = await fetch("/api/vendor/batch?batch=" + current).catch(() => null);
      if (stop || !res?.ok) return;
      const items: string[] = await res.json();
      change(items);
      if (items.every((x) => x === "done" || x === "failed")) {
        stop = true;
        if (pending) { router.refresh(); onDone?.(); }
      } else pending = true;
    }
    void poll();
    const interval = setInterval(() => {
      if (!stop) void poll();
    }, 5000);
    return () => {
      stop = true;
      clearInterval(interval);
    };
  }, [batch, current, router, onDone]);
  if (!current || !states.length) return null;
  const failed = states.filter((x) => x === "failed").length,
    done = states.filter((x) => x === "done").length;
  return (
    <div role="status" className="my-3 flex flex-wrap items-center gap-3 text-sm">
      {zh ? "最近一次批量操作" : "Latest batch"}
      <progress className="accent-emerald-900" max={states.length || 1} value={done + failed} />
      {zh ? "已完成" : "Completed"} {done}/{states.length}{" "}
      {done + failed < states.length && (
        <span>
          {zh ? "处理中" : "Processing"}: {states.length - done - failed}
        </span>
      )}
      {failed > 0 && (
        <span className="text-red-700">
          {zh ? "未完成，请联系平台" : "Failed, contact support"}: {failed}
        </span>
      )}
    </div>
  );
}
function useList(counts = false) {
  const [list, set] = useState<Template[]>([]);
  const [rev, refresh] = useState(0);
  useEffect(() => {
    fetch("/api/vendor/batch" + (counts ? "?counts=1" : ""))
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(set)
      .catch(() => toast.error("Could not load delivery templates"));
  }, [counts, rev]);
  return { list, reload: () => refresh((n) => n + 1) };
}
export function TemplatePicker({ prices, update }: { prices: Pricing; update: (p: Pricing) => void }) {
  const { list } = useList(),
    zh = useI18n().language === "zh";
  const codes = Object.keys(prices);
  if (!list.length || !codes.length) return null;
  const active = list.find((t) =>
    codes.every((k) => prices[k].template === t.id && prices[k].revision === t.revision),
  );
  return (
    <label className="mb-3 flex flex-wrap items-center gap-3 text-sm">
      {zh ? "运费模板" : "Delivery template"}
      <select
        className={control + " max-w-full"}
        value={active?.id ?? ""}
        onChange={(e) => {
          const t = list.find((t) => t.id === e.target.value);
          if (t && codes.some((k) => !t.rates[k]))
            return toast.error(
              (zh ? "模板缺少运费：" : "Missing rates: ") + codes.filter((k) => !t.rates[k]).join(", "),
            );
          update(
            Object.fromEntries(
              codes.map((k) => [
                k,
                t
                  ? applyRate(prices[k], t.rates[k], t)
                  : { currency: prices[k].currency, items: prices[k].items },
              ]),
            ),
          );
        }}
      >
        <option value="">{zh ? "自定义 / 原运费" : "Custom / existing rates"}</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function DeliverySettings({ initial }: { initial: Settings }) {
  const { language } = useI18n(),
    zh = language === "zh";
  const [tab, select] = useState(false);
  const [dirty, mark] = useState(false);
  const [settings, set] = useState(initial);
  const coverage = useCoverage();
  const [batch,track]=useState("");
  const [targets,open]=useState<string[]>([]);
  return (
    <>
      <div className="mb-5 flex gap-2">
        {[zh ? "销售国家" : "Countries", zh ? "运费模板" : "Delivery templates"].map((name, i) => (
          <button
            key={i}
            className={tab === !!i ? primary : control}
            onClick={() => {
              if (tab === !!i || (dirty && !confirm(zh ? "放弃未保存的更改？" : "Discard unsaved changes?")))
                return;
              mark(false);
              select(!!i);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {tab ? (
        <Templates settings={settings} mark={mark} />
      ) : (
        <>
          {batch && <Progress key={batch} batch={batch} onDone={coverage.reload}/>}
          <MarketSettings initial={settings} mark={mark} coverage={coverage} onSaved={next=>{
            const added=enabledMarkets(next).filter(k=>!settings[k]?.enabled);
            set(next);
            if(added.length) open(added);
          }} />
          {(!!targets.length || !!coverage.target) && <PricingDialog targets={targets} coverage={coverage} settings={settings}
            close={()=>{open([]);coverage.start("")}} submit={async changes=>track((await send({action:"save",changes})).batch)}/>}
        </>
      )}
    </>
  );
}
function Templates({ settings, mark }: { settings: Settings; mark: (v: boolean) => void }) {
  const { language } = useI18n(),
    zh = language === "zh";
  const names = new Intl.DisplayNames(language, { type: "region" });
  const { list, reload } = useList(true);
  const [draft, set] = useState<Template | null>(null),
    [busy, wait] = useState(false),
    [batch, track] = useState("");
  const codes = enabledMarkets(settings);
  const units = Array.from(new Set(codes.map((k) => currencies[k])));
  const [unit, choose] = useState(units[0]),
    [amount, fill] = useState("");
  function open(t: Template | null) {
    set(t);
    mark(!!t);
    fill("");
  }
  const money = (v: string) => /^(?:\d{1,8}(?:\.\d{0,2})?)?$/.test(v);
  async function save(apply: boolean) {
    if (!draft) return;
    wait(true);
    try {
      const body = {
        ...draft,
        id: draft.id || undefined,
        revision: draft.revision || undefined,
        rates: Object.fromEntries(codes.filter((k) => draft.rates[k]).map((k) => [k, draft.rates[k]])),
        action: "template",
        apply,
      };
      let result = await send(body);
      if (result.snapshot) {
        if (
          !confirm(
            zh
              ? `将同步更新 ${result.count} 个关联产品的运费和网站售价，确定继续？`
              : `Update delivery and website prices on ${result.count} linked products?`,
          )
        )
          return;
        result = await send({ ...body, confirmed: result.snapshot });
      }
      track(result.batch ?? "");
      open(null);
      reload();
      toast.success(zh ? "模板已保存" : "Template saved");
    } catch (e) {
      toast.error(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="max-w-4xl space-y-4 text-sm">
      <Progress key={batch} batch={batch} />
      {!draft ? (
        <>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{zh ? "运费模板" : "Delivery templates"}</h2>
            <button
              className={primary}
              disabled={!codes.length}
              onClick={() =>
                open({
                  id: "",
                  name: "",
                  revision: "",
                  rates: Object.fromEntries(codes.map((k) => [k, settings[k].shipping])),
                })
              }
            >
              {zh ? "创建模板" : "Create template"}
            </button>
          </div>
          {!codes.length && <p>{zh ? "请先开启销售国家。" : "Enable sales countries first."}</p>}
          {list.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4"
            >
              <strong className="min-w-0 flex-1 break-words">{t.name}</strong>
              <span>
                {Object.keys(t.rates).length} {zh ? "个国家" : "countries"} · {t.count}{" "}
                {zh ? "个在线产品" : "live products"}
              </span>
              <button className={control} onClick={() => open(t)}>
                {zh ? "编辑" : "Edit"}
              </button>
              <button
                title={zh ? "复制" : "Duplicate"}
                onClick={() => open({ ...t, id: "", revision: "", name: t.name + " (2)" })}
              >
                <Copy size={16} />
              </button>
              <button
                title={zh ? "删除" : "Delete"}
                disabled={!!t.count}
                className="disabled:opacity-30"
                onClick={async () => {
                  if (confirm((zh ? "删除模板？" : "Delete template? ") + t.name))
                    try {
                      await send({ action: "delete", id: t.id });
                      reload();
                    } catch (e) {
                      toast.error(String(e));
                    }
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </>
      ) : (
        <fieldset disabled={busy} className="space-y-4">
          <label>
            {zh ? "模板名称" : "Template name"}
            <input
              className={control + " mt-1 block w-full"}
              maxLength={80}
              value={draft.name}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <select className={control} value={unit} onChange={(e) => choose(e.target.value)}>
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
            <input
              className={control + " w-28"}
              inputMode="decimal"
              value={amount}
              onChange={(e) => money(e.target.value) && fill(e.target.value)}
            />
            <button
              disabled={!amount}
              className={control}
              onClick={() =>
                set({
                  ...draft,
                  rates: {
                    ...draft.rates,
                    ...Object.fromEntries(
                      codes.filter((k) => currencies[k] === unit).map((k) => [k, amount]),
                    ),
                  },
                })
              }
            >
              {zh ? "批量填写" : "Apply"} {unit}
            </button>
            <button
              className={control}
              onClick={() => set({ ...draft, rates: Object.fromEntries(codes.map((k) => [k, "0"])) })}
            >
              {zh ? "全部包邮" : "Free delivery"}
            </button>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line bg-white">
            {codes.map((k) => (
              <label key={k} className="flex items-center gap-2 p-3">
                <span className="flex-1">{names.of(k)}</span>
                <input
                  inputMode="decimal"
                  className={control + " w-28"}
                  value={draft.rates[k] ?? ""}
                  onChange={(e) =>
                    money(e.target.value) && set({ ...draft, rates: { ...draft.rates, [k]: e.target.value } })
                  }
                />
                {currencies[k]}{" "}
                {draft.id && list.find((t) => t.id === draft.id)?.rates[k] !== draft.rates[k] && (
                  <small>
                    {zh ? "原" : "Was"} {list.find((t) => t.id === draft.id)?.rates[k] || "-"}
                  </small>
                )}
              </label>
            ))}
          </div>
          <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-white p-3">
            <button className={control} onClick={() => open(null)}>
              {zh ? "取消" : "Cancel"}
            </button>
            <button className={primary} disabled={!draft.name.trim()} onClick={() => save(false)}>
              {draft.id ? (zh ? "仅用于新产品" : "New products only") : zh ? "保存" : "Save"}
            </button>
            {!!draft.id && (
              <button className={primary} disabled={!draft.name.trim()} onClick={() => save(true)}>
                {zh ? "保存并更新关联产品" : "Save and update linked products"}
              </button>
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}
