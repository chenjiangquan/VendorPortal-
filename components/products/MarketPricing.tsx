"use client";

import type { useCoverage } from "./QuickPricing";
import { ShippingRules } from "./ShippingRules";
import Link from "next/link";
import { CheckCheck, MinusCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { availableCountries, configurableCountries, currencies, enabledMarkets, shippingFor, priceKey, total, type Pricing, type Settings, type OptionValues } from "@/lib/market-pricing";

const field = "mt-1 w-full min-w-0 rounded-md border border-line bg-white px-3 py-2 text-sm text-ink disabled:bg-panel";
function Toggle({ label, checked, disabled, change }: { label: string; checked: boolean; disabled?: boolean; change: (v:boolean)=>void }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled}
    onClick={() => change(!checked)} className="flex h-6 w-11 shrink-0 items-center rounded-full bg-slate-300 p-1 aria-checked:bg-[#103f27] disabled:opacity-50">
    <span className={"size-4 rounded-full bg-white shadow transition-transform " + (checked ? "translate-x-5" : "")} />
  </button>;
}

function Amount({ label, value, disabled, change, yen, currency, invalid }: {
  label: string; value: string; disabled?: boolean; change: (value:string)=>void; yen: boolean; currency?: string; invalid?: boolean;
}) {
  return <label className="min-w-0 text-xs font-medium text-slate-600">{label}
    <span className="relative block">
      <input inputMode="decimal" disabled={disabled} aria-invalid={invalid} className={field + (currency ? " pr-14" : "") + " aria-invalid:border-red-600 aria-invalid:bg-red-50"} value={value} onChange={e => {
        const v = e.target.value.replace(",", ".");
        if ((yen ? /^\d{0,8}$/ : /^(?:\d{1,8}(?:\.\d{0,2})?)?$/).test(v)) change(v);
      }} />
      {currency && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center pt-1 font-semibold text-slate-500">{currency}</span>}
    </span>
  </label>;
}

const priority = ["US", "CA", "GB", "AU", "DE", "FR", "IT", "ES", "NL", "AE"];
const orderedCountries = [
  ...priority.filter(code => configurableCountries.includes(code)),
  ...configurableCountries.filter(code => !priority.includes(code))
];

export function MarketSettings({ initial, onSaved, coverage }: { coverage:ReturnType<typeof useCoverage>; initial: Settings; onSaved:(value:Settings)=>void }) {
  const { language } = useI18n();
  const zh = language === "zh";
  const names = new Intl.DisplayNames(language, { type: "region" });
  const router = useRouter();
  const [settings, set] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [filter, setFilter] = useState("all");
  const [currency, selectCurrency] = useState("");
  const [amount, setAmount] = useState("");
  const [validate, setValidate] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const enabled = orderedCountries.filter(code => settings[code]?.enabled);
  const enabledCount = enabled.length;
  const allOn = enabledCount === orderedCountries.length;
  const units = [...new Set(enabled.map(code => currencies[code]))];
  const unit = units.includes(currency) ? currency : units[0];
  const group = enabled.filter(code => currencies[code] === unit);
  const missing = enabled.filter(code => !settings[code].shipping);
  const dirty = orderedCountries.some(code =>
    !!settings[code]?.enabled !== !!saved[code]?.enabled ||
    (settings[code]?.shipping ?? "") !== (saved[code]?.shipping ?? "") || JSON.stringify(settings[code]?.tiers)!==JSON.stringify(saved[code]?.tiers));
  const countries = orderedCountries.filter(code =>
    (filter === "all" || !!settings[code]?.enabled === (filter === "on")) &&
    [code, names.of(code), currencies[code]].some(text => text?.toLowerCase().includes(query))
  );
  const [busy, saving] = useState(false);
  const [editing,edit] = useState("");
  useEffect(() => {
    if (!dirty) return;
    const message = zh ? "国家和运费设置尚未保存，确定离开吗？" : "Leave without saving your market settings?";
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function navigate(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download") ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, zh]);

  useEffect(() => { setAmount(""); }, [unit]);

  function toggleAll() {
    set(Object.fromEntries(orderedCountries.map(code => [
      code, { ...settings[code], enabled: !allOn, shipping: settings[code]?.shipping ?? "" }
    ])));
    setSearch("");
    setFilter("all");
    setValidate(false);
  }

  function applyShipping(codes: string[], shipping: string) {
    if (codes.some(code=>settings[code]?.tiers?.length) && !confirm(zh?"将用统一运费替换所选国家的分档运费，确定继续？":"Replace tiered rates with a flat fee for these countries?")) return;
    const next = { ...settings };
    for (const code of codes) next[code] = { enabled:true, shipping };
    set(next);
    setAmount("");
  }

  async function save(rule?: Settings[string]) {
    const next = rule ? { ...saved, [editing]: rule } : settings;
    if (!rule && missing.length) {
      setValidate(true);
      setFilter("all");
      setSearch("");
      requestAnimationFrame(() => {
        const first = list.current?.querySelector<HTMLButtonElement>('input[aria-invalid="true"]');
        first?.focus({ preventScroll: true });
        first?.scrollIntoView({ block: "center" });
      });
      return;
    }
    const changed = availableCountries.filter(k=>!!next[k]?.enabled !== !!saved[k]?.enabled);
    if (changed.length && !confirm((zh ? "确认同步销售范围？关闭将停售，重新开启将恢复该国已有报价。无报价商品不会自动上架。" : "Sync market access? Disabling stops sales. Re-enabling restores existing quotes only.") + "\n" + changed.map(k=>(settings[k]?.enabled ? "+ " : "− ") + names.of(k)).join(", "))) return;
    saving(true);
    try {
      const res = await fetch("/api/vendor/markets", { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(next) });
      if(res.status===409){
        toast.error(zh?"产品正在更新，请稍后再更改销售国家。":"Products are updating. Retry market changes later.");
        return;
      }
      if (!res.ok) throw Error();
      setSaved(next);
      if (rule) {
        set({ ...settings, [editing]: rule });
        edit("");
      } else setValidate(false);
      onSaved(next);
      toast.success(zh ? "市场设置已保存" : "Markets saved");
      router.refresh();
    } catch { toast.error(zh ? "保存失败，请重试" : "Could not save markets"); }
    finally { saving(false); }
  }
  return <div className="w-full">
    {editing && <ShippingRules code={editing} rule={settings[editing]} close={()=>edit("")} busy={busy} apply={save}/>}
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">{zh ? "新商品销售国家" : "Countries for new products"} ({enabledCount}/{orderedCountries.length})</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={toggleAll}
          className="flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-[15px]! leading-6! font-medium text-[#103f27] disabled:opacity-50">
          {allOn ? <MinusCircle className="size-4" aria-hidden="true" /> : <CheckCheck className="size-4" aria-hidden="true" />}
          {allOn ? (zh ? "关闭全部" : "Disable all") : (zh ? "全部开启" : "Enable all")}{(query || filter !== "all") && ` (${orderedCountries.length})`}
        </button>
        <button type="button" disabled={busy} onClick={()=>save()} className="rounded-md bg-[#103f27] px-4 py-2 text-[15px]! leading-6! text-white disabled:opacity-60">{zh ? "保存设置" : "Save changes"}</button>
      </div>
    </div>
    <p className="mb-3 text-sm text-amber-800">{availableCountries.length
      ? (zh ? "关闭国家将停售该国的分国定价商品。默认运费仅用于新报价。" : "Turning off a country stops sales of market-priced products there. Default delivery applies to new quotes only.")
      : (zh ? "试用模式：仅保存至商家后台，未同步到 Shopify。" : "Preview: saved in the portal only. Shopify sync is off.")}</p>
    {enabledCount > 0 && <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-line bg-white p-4">
      <label className="text-xs font-medium text-slate-600">{zh ? "币种" : "Currency"}
        <select className={field + " block"} disabled={busy} value={unit} onChange={e=>selectCurrency(e.target.value)}>
          {units.map(u => <option key={u}>{u}</option>)}
        </select>
      </label>
      <Amount label={zh ? "批量设置默认单件运费" : "Default delivery per item"} value={amount} change={setAmount} currency={unit} yen={unit==="JPY"} disabled={busy} />
      <button type="button" className="rounded-md border border-line px-3 py-2 text-[15px]! leading-6! font-medium disabled:opacity-50"
        disabled={busy || !amount} onClick={()=>applyShipping(group, amount)}>
        {zh ? `应用到全部 ${unit} 国家 (${group.length})` : `Apply to all ${unit} countries (${group.length})`}
      </button>
      <button type="button" className="rounded-md border border-line px-3 py-2 text-[15px]! leading-6! font-medium text-[#103f27] disabled:opacity-50"
        disabled={busy} onClick={()=>applyShipping(enabled, "0")}>
        {zh ? "已开启国家全部包邮" : "Free delivery for all enabled countries"} ({enabledCount})
      </button>
    </div>}
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {["all","on","off"].map((key,i)=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}
        className="rounded-md border border-line bg-white px-3 py-2 text-[15px]! leading-6! aria-pressed:bg-[#103f27] aria-pressed:text-white">
        {(zh ? ["全部","已开启","未开启"] : ["All","Enabled","Disabled"])[i]} ({[orderedCountries.length,enabledCount,orderedCountries.length-enabledCount][i]})
      </button>)}
    <input type="search" className={field + " mt-0 flex-1 basis-52"} value={search} onChange={e=>setSearch(e.target.value)}
      aria-label={zh ? "搜索国家或币种" : "Search country or currency"}
      placeholder={zh ? "搜索国家或币种" : "Search country or currency"} />
    </div>
    {validate && missing.length > 0 && <p className="mb-3 text-sm text-red-700" role="alert">
      {zh ? `还有 ${missing.length} 个国家未填运费，包邮请填 0。` : `Missing delivery rates: ${missing.length}. Enter 0 for free delivery.`}
    </p>}
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
      <strong>{zh?"产品覆盖情况":"Product coverage"}</strong>
      {coverage.data ? (zh ? `仅统计未停售、无待审申请的在线分国定价商品（${coverage.data.total}）。旧版统一定价商品（${coverage.data.legacy}）保持不变。` : `Active market-priced products without pending reviews: ${coverage.data.total}. Legacy products unchanged: ${coverage.data.legacy}.`) : coverage.status}
      <button type="button" onClick={coverage.reload} className="underline">{zh?"刷新":"Refresh"}</button>
    </div>
    <div ref={list} className="divide-y divide-line rounded-lg border border-line bg-white">
      {!countries.length && <p className="p-4 text-sm">{zh ? "未找到国家" : "No countries found"}</p>}
      {countries.map(code => {
        const currency = currencies[code];
        const row = settings[code] ?? { enabled:false, shipping:"" };
        const name = names.of(code) ?? code;
        return <div key={code} className="flex flex-wrap items-center gap-3 p-4">
          <Toggle label={name} checked={row.enabled} disabled={busy}
            change={enabled=>set({...settings,[code]:{...row,enabled}})} />
          <span className="flex-1 text-sm font-semibold">{name} · {currency}</span>
          {!!availableCountries.length && !availableCountries.includes(code) &&
            <span className="text-xs text-amber-800">{zh ? "仅预设" : "Preview only"}</span>}
          {row.enabled && coverage.data && <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>{zh?"已报价":"Quoted"} {coverage.data.counts[code]??0}/{coverage.data.total}</span>
            {(coverage.data.counts[code]??0)<coverage.data.total && availableCountries.includes(code) &&
              <button type="button" disabled={busy||dirty} className="font-medium text-emerald-900 underline disabled:opacity-50" onClick={()=>coverage.start(code)}>
                {zh?"补充报价":"Add quotes"} ({coverage.data.total-(coverage.data.counts[code]??0)})
              </button>}
          </div>}
          {row.enabled && <div className="flex items-center gap-3 text-sm">
            <span className="text-xs text-slate-600">{row.tiers?.length ? (zh ? `分档运费 · ${row.tiers.length+1} 档` : `${row.tiers.length+1} delivery tiers`) : row.shipping ? (Number(row.shipping)===0 ? (zh?"包邮":"Free delivery") : row.shipping+" "+currency) : (zh?"未设置运费":"Delivery not set")}</span>
            <button type="button" disabled={busy} aria-invalid={validate && !row.shipping} onClick={()=>edit(code)} className="rounded-md border border-line bg-white px-4 py-2 text-[13px]! leading-5! font-medium text-[#103f27] hover:bg-panel aria-invalid:border-red-600">{zh?"设置":"Set delivery"}</button>
          </div>}
        </div>;
      })}
    </div>
  </div>;
}

export function MarketPricing({ settings, prices, update, rows, readOnly }: {
  settings: Settings; prices: Pricing; update: (prices: Pricing) => void; rows: OptionValues[]; readOnly: boolean;
}) {
  const {language} = useI18n();
  const zh = language === "zh";
  const names = new Intl.DisplayNames(language,{type:"region"});
  const countries = enabledMarkets(settings);
  if (!countries.length) return <div className="md:col-span-2 rounded-md bg-panel p-4 text-sm">
    {zh ? "开启销售国家后即可填写价格。" : "Enable a sales country before entering prices."}{" "}
    <Link href="/vendor/markets" className="font-semibold text-[#103f27] underline">{zh ? "销售市场" : "Sales markets"}</Link>
  </div>;
  return <div className="divide-y divide-line md:col-span-2">
    {countries.map(code => {
      const market = prices[code];
      const name = names.of(code) ?? code;
      const currency = currencies[code];
      return <div key={code} className="space-y-3 py-3">
        <div className="flex items-center gap-3 text-sm font-semibold">
          <Toggle label={name} checked={!!market} disabled={readOnly} change={enabled=>{
            const next = {...prices};
            if (enabled) next[code] = { currency, items:{} };
            else delete next[code];
            update(next);
          }} />
          {name} · {currency}
        </div>
        {market && rows.map(row=>{
          const key = priceKey(row);
          const item = market.items[key] ?? {price:"", shipping:market.rate ?? shippingFor(settings[code],""), compare:""};
          const labels = {price:zh?"商品售价":"Item price",shipping:zh?"单件运费":"Delivery per item",compare:zh?"折扣前商品价":"Compare-at price"};
          return <div key={key} className="space-y-2 text-sm">
            <div className="break-words font-medium">{[row.option1_value,row.option2_value,row.option3_value].filter(Boolean).join(" / ")}</div>
            <div className="grid grid-cols-2 items-end gap-2 xl:grid-cols-4">
              {(["price","shipping","compare"] as const).map(k=><Amount key={k} label={labels[k]} yen={code==="JP"} value={item[k]} disabled={readOnly}
                change={v=>{
                  const items = {...market.items,[key]:{...item,[k]:v}};
                  if(k==="price" && market.rate===undefined && settings[code].tiers?.length)
                    items[key].shipping=shippingFor(settings[code],v);
                  if(k==="shipping"){
                    for(const id of Object.keys(items)) items[id]={...items[id],shipping:v};
                    update({...prices,[code]:{currency,items,rate:v}});
                  } else update({...prices,[code]:{...market,items}});
                }} />)}
              <div className="break-words rounded-md bg-emerald-50 p-2 text-xs text-emerald-950">{zh?"含运费售价":"Delivered price"}
                <strong className="block text-sm">{item.price && item.shipping ? currency+" "+total(item.price,item.shipping) : "-"}</strong>
              </div>
            </div>
          </div>;
        })}
      </div>;
    })}
  </div>;
}
