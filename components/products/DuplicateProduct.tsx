"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";

export function DuplicateProduct({ id, title, expanded = false }: {
  id: string; title: string; expanded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const router = useRouter();
  const { language, t } = useI18n();
  const zh = language === "zh";
  const label = zh ? "复制产品" : "Duplicate product";
  const options = [
    ["images", zh ? "图片" : "Images"],
    ["category", zh ? "分类" : "Category"],
    ["description", zh ? "产品描述与参数" : "Description and details"],
    ["variants", zh ? "规格" : "Variants"],
    ["prices", zh ? "价格和原价" : "Prices and compare-at prices"],
    ["skus", "SKU"],
    ["stock", zh ? "库存数量" : "Inventory quantities"],
  ] as const;

  async function duplicate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    const nextTitle = String(form.get("title")).trim();
    if (nextTitle.length < 3) {
      setError(zh ? "标题至少需要 3 个字符。" : "Enter at least 3 characters.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/vendor/products/${id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextTitle,
          ...Object.fromEntries(options.map(([key]) => [key, form.has(key)])),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw Error(json.error);
      router.push(`/vendor/products/new?draft=${json.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Copy failed");
      lock.current = false;
      setBusy(false);
    }
  }

  return <>
    <button type="button" title={label} aria-label={expanded ? label : label + ": " + title}
      onClick={() => { setError(""); setOpen(true); }}
      className="inline-flex items-center gap-2 rounded p-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50">
      <Copy size={17} />{expanded && label}
    </button>
    {open && createPortal(
      <dialog ref={el => { if (el && !el.open) el.showModal(); }}
        onClose={() => setOpen(false)} onCancel={e => { if (busy) e.preventDefault(); }}
        onClick={e => e.stopPropagation()} aria-label={label}
        className="m-auto max-h-[90dvh] w-[min(560px,92vw)] rounded-lg border border-line bg-white text-sm text-ink shadow-xl backdrop:bg-black/40">
        <form onSubmit={duplicate}>
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="text-base font-semibold">{label}</h2>
            <button type="button" disabled={busy} aria-label={t("common.close")}
              onClick={() => setOpen(false)} className="rounded p-1.5 hover:bg-panel"><X size={18} /></button>
          </header>
          <fieldset disabled={busy} className="space-y-5 p-5">
            <label className="block font-semibold">
              {t("product.title")}
              <input autoFocus name="title" minLength={3} maxLength={255} required
                className="focus-ring mt-2 w-full rounded-md border border-line px-3 py-2.5 font-normal"
                defaultValue={title.slice(0, 245) + (zh ? " (副本)" : " (Copy)")} />
            </label>
            <fieldset className="space-y-3">
              <legend className="font-semibold">{zh ? "选择要复制的内容" : "Details to copy"}</legend>
              {options.map(([key, text]) => <label key={key} className="flex cursor-pointer items-center gap-2.5">
                <input type="checkbox" className="size-4 accent-[#103f27]" name={key}
                  defaultChecked={key !== "stock" && key !== "skus"} />{text}
              </label>)}
            </fieldset>
            <p className="text-sm text-stone-600">{zh
              ? "副本将作为新草稿打开，不复制条码或 Shopify 关联。"
              : "Opens as a new draft without barcodes or Shopify links."}</p>
            {error && <p role="alert" className="text-red-700">{error}</p>}
          </fieldset>
          <footer className="flex justify-end gap-2 border-t border-line px-5 py-3 font-semibold">
            <button type="button" disabled={busy} onClick={() => setOpen(false)}
              className="rounded-md border border-line px-4 py-2">{t("common.cancel")}</button>
            <button disabled={busy} className="rounded-md bg-[#103f27] px-4 py-2 text-white disabled:opacity-60">
              {busy ? (zh ? "复制中…" : "Duplicating…") : label}
            </button>
          </footer>
        </form>
      </dialog>, document.body)}
  </>;
}
