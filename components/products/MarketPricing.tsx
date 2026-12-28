"use client";

import Link from "next/link";
import { CheckCheck } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { availableCountries, configurableCountries, currencies, enabledMarkets, priceKey, total, type Pricing, type Settings, type OptionValues } from "@/lib/market-pricing";

const field = "mt-1 w-full min-w-0 rounded-md border border-line bg-white px-3 py-2 text-sm text-ink disabled:bg-panel";
function Toggle({ label, checked, disabled, change }: { label: string; checked: boolean; disabled?: boolean; change: (v:boolean)=>void }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled}
    onClick={() => change(!checked)} className="flex h-6 w-11 shrink-0 items-center rounded-full bg-slate-300 p-1 aria-checked:bg-[#103f27] disabled:opacity-50">
    <span className={"size-4 rounded-full bg-white shadow transition-transform " + (checked ? "translate-x-5" : "")} />
  </button>;
}

function Amount({ label, value, disabled, change, yen, currency }: {
  label: string; value: string; disabled?: boolean; change: (value:string)=>void; yen: boolean; currency?: string;
}) {
  return <label className="min-w-0 text-xs font-medium text-slate-600">{label}
    <span className="relative block">
      <input inputMode="decimal" disabled={disabled} className={currency ? field + " pr-14" : field} value={value} onChange={e => {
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

export function MarketSettings({ initial }: { initial: Settings }) {
  const { language } = useI18n();
  const zh = language === "zh";
  const names = new Intl.DisplayNames(language, { type: "region" });
  const router = useRouter();
  const [settings, set] = useState(initial);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const enabledCount = orderedCountries.filter(code => settings[code]?.enabled).length;
  const countries = orderedCountries.filter(code =>
    [code, names.of(code), currencies[code]].some(text => text?.toLowerCase().includes(query))
  );
  const [busy, saving] = useState(false);
  function enableAll() {
    set(Object.fromEntries(orderedCountries.map(code => [
      code, { enabled: true, shipping: settings[code]?.shipping ?? "" }
    ])));
    setSearch("");
  }

  async function save() {
    if (Object.values(settings).some(row => row.enabled && !row.shipping)) {
      toast.error(zh ? "请填写单件运费，包邮填 0。" : "Enter delivery per item. Use 0 for free delivery.");
      return;
    }
    saving(true);
    try {
      const res = await fetch("/api/vendor/markets", { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(settings) });
      if (!res.ok) throw Error();
      toast.success(zh ? "市场设置已保存" : "Markets saved");
      router.refresh();
    } catch { toast.error(zh ? "保存失败，请重试" : "Could not save markets"); }
    finally { saving(false); }
  }
  return <div className="max-w-4xl">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">{zh ? "新商品销售国家" : "Countries for new products"} ({enabledCount}/{orderedCountries.length})</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || enabledCount === orderedCountries.length} onClick={enableAll}
          className="flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm font-medium text-[#103f27] disabled:opacity-50">
          <CheckCheck className="size-4" aria-hidden="true" />
          {zh ? "全部开启" : "Enable all"}{query && ` (${orderedCountries.length})`}
        </button>
        <button type="button" disabled={busy} onClick={save} className="rounded-md bg-[#103f27] px-4 py-2 text-sm text-white disabled:opacity-60">{zh ? "保存设置" : "Save changes"}</button>
      </div>
    </div>
    <p className="mb-3 text-sm text-amber-800">{availableCountries.length
      ? (zh ? "关闭国家将停售该国的分国定价商品。默认运费仅用于新报价。" : "Turning off a country stops sales of market-priced products there. Default delivery applies to new quotes only.")
      : (zh ? "试用模式：仅保存至商家后台，未同步到 Shopify。" : "Preview: saved in the portal only. Shopify sync is off.")}</p>
    <input type="search" className={field + " mb-3"} value={search} onChange={e=>setSearch(e.target.value)}
      aria-label={zh ? "搜索国家或币种" : "Search country or currency"}
      placeholder={zh ? "搜索国家或币种" : "Search country or currency"} />
    <div className="divide-y divide-line rounded-lg border border-line bg-white">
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
          {row.enabled && <Amount label={zh ? "默认单件运费" : "Default delivery per item"} currency={currency} value={row.shipping} yen={code==="JP"} disabled={busy}
              change={shipping=>set({...settings,[code]:{...row,shipping}})} />}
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
          const item = market.items[key] ?? {price:"", shipping:settings[code].shipping, compare:""};
          const labels = {price:zh?"商品售价":"Item price",shipping:zh?"单件运费":"Delivery per item",compare:zh?"折扣前商品价":"Compare-at price"};
          return <div key={key} className="space-y-2 text-sm">
            <div className="break-words font-medium">{[row.option1_value,row.option2_value,row.option3_value].filter(Boolean).join(" / ")}</div>
            <div className="grid grid-cols-2 items-end gap-2 xl:grid-cols-4">
              {(["price","shipping","compare"] as const).map(k=><Amount key={k} label={labels[k]} yen={code==="JP"} value={item[k]} disabled={readOnly}
                change={v=>update({...prices,[code]:{currency,items:{...market.items,[key]:{...item,[k]:v}}}})} />)}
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
