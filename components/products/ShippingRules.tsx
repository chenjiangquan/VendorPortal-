"use client";
import { useEffect, useState, useRef } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { currencies, tiersSchema, type Settings } from "@/lib/market-pricing";
import { useI18n } from "@/lib/i18n";

export function ShippingRules({
  code,
  rule,
  close,
  busy,
  apply,
}: {
  code: string;
  rule: Settings[string];
  close: () => void;
  busy: boolean;
  apply: (value: Settings[string]) => void;
}) {
  const { language } = useI18n(),
    zh = language === "zh",
    currency = currencies[code];
  const dialog = useRef<HTMLDialogElement>(null);
  const [tiers, set] = useState(rule.tiers ?? []);
  const [last, change] = useState(rule.shipping);
  const [error, show] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function input(label: string, value: string, update: (text: string) => void) {
    return (
      <input
        aria-label={label}
        inputMode="decimal"
        className="min-w-0 w-full rounded-md border border-line bg-white px-2 py-2 tabular-nums"
        value={value}
        placeholder="0"
        onChange={(e) => {
          const v = e.target.value.replace(",", ".");
          if ((currency === "JPY" ? /^\d{0,8}$/ : /^(?:\d{1,8}(?:\.\d{0,2})?)?$/).test(v)) update(v);
        }}
      />
    );
  }
  function save() {
    if (!tiersSchema.safeParse(tiers).success || !last || last.endsWith(".")) {
      show(true);
      return;
    }
    apply({ enabled: true, shipping: last, ...(tiers.length ? { tiers } : {}) });
  }
  return (
    <dialog
      aria-labelledby="delivery-heading"
      ref={dialog}
      onCancel={(e) => (busy ? e.preventDefault() : close())}
      className="m-auto max-h-[90dvh] w-[95vw] max-w-xl overflow-auto rounded-lg bg-white text-sm text-ink shadow-xl backdrop:bg-black/40"
    >
      <fieldset disabled={busy} className="min-w-0">
        <div className="flex items-center justify-between border-b border-line p-4">
          <h2 id="delivery-heading" className="font-semibold text-base">
            {zh ? "设置单件运费" : "Set delivery per item"} ·{" "}
            {new Intl.DisplayNames(language, { type: "region" }).of(code)} ({currency})
          </h2>
          <button type="button" aria-label={zh ? "关闭" : "Close"} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="space-y-4 p-4">
          <p className="text-slate-600">
            {zh
              ? "按每个规格的商品售价计算，不含运费。运费填 0 表示包邮。"
              : "Based on each variant’s price before delivery. Enter 0 for free delivery."}
          </p>
          <div className="grid grid-cols-[1fr_1fr_1fr_28px] gap-2 items-center rounded-md bg-panel p-3 text-xs font-semibold">
            <span>{zh ? "起价（含）" : "From (incl.)"}</span>
            <span>{zh ? "低于" : "Below"}</span>
            <span>
              {zh ? "运费" : "Delivery"} ({currency})
            </span>
          </div>
          {tiers.map((t, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_28px] items-center gap-2 px-3">
              <span className="break-all">{i ? tiers[i - 1].below || "—" : "0"}</span>
              {input((zh ? "低于 " : "Below ") + (i + 1), t.below, (below) =>
                set(tiers.map((v, j) => (j === i ? { ...v, below } : v))),
              )}
              {input((zh ? "运费 " : "Delivery ") + (i + 1), t.shipping, (shipping) =>
                set(tiers.map((v, j) => (j === i ? { ...v, shipping } : v))),
              )}
              <button
                type="button"
                title={zh ? "删除此档" : "Remove tier"}
                className="p-1 text-slate-600 hover:text-red-700"
                onClick={() => set(tiers.filter((_, j) => j !== i))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_1fr_1fr_28px] items-center gap-2 px-3">
            <span className="break-all">{tiers.length ? tiers.at(-1)?.below || "—" : "0"}</span>
            <span>{zh ? "不限" : "No limit"}</span>
            {input(zh ? "最高档运费" : "Final delivery rate", last, change)}
          </div>
          <button
            type="button"
            disabled={tiers.length >= 30}
            className="inline-flex items-center gap-1 font-medium text-emerald-900 disabled:opacity-40"
            onClick={() => set([...tiers, { below: "", shipping: "" }])}
          >
            <Plus size={16} />
            {zh ? "添加价格区间" : "Add price tier"}
          </button>
          {error && (
            <p role="alert" className="text-red-700">
              {zh
                ? "请填完整运费和金额，门槛须大于 0 并逐档递增。"
                : "Complete all fields. Thresholds must be positive and strictly increasing."}
            </p>
          )}
          <p className="text-xs text-slate-600">
            {zh
              ? "仅用于新报价，不更新已报价商品。"
              : "Applies to new quotes only. Existing quotes stay unchanged."}
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t border-line p-4">
          <button type="button" className="rounded-md border border-line px-4 py-2" onClick={close}>
            {zh ? "取消" : "Cancel"}
          </button>
          <button type="button" className="rounded-md bg-[#103f27] px-4 py-2 text-white" onClick={save}>
            {busy ? (zh ? "保存中…" : "Saving…") : zh ? "保存" : "Save"}
          </button>
        </div>
      </fieldset>
    </dialog>
  );
}
