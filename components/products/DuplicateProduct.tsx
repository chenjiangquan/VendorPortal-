"use client";
import { useState } from "react";
import { Copy, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";

export function DuplicateProduct({
  id,
  title,
  expanded = false,
}: {
  id: string;
  title: string;
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const { language, t } = useI18n();
  const zh = language === "zh";
  const label = zh ? "复制产品" : "Duplicate product";
  return (
    <>
      <button
        title={label}
        aria-label={label + ": " + title}
        className="inline-flex items-center gap-2 rounded p-2 text-sm text-emerald-900 hover:bg-emerald-50"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <Copy size={17} />
        {expanded && label}
      </button>
      {open && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onClose={() => setOpen(false)}
          aria-label={label}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          className="m-auto w-[min(440px,92vw)] rounded-lg bg-white p-6 text-left text-sm text-ink shadow-xl backdrop:bg-black/40"
        >
          <form
            className="space-y-5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const fd = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              try {
                const res = await fetch("/api/vendor/products/" + id + "/duplicate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    title: fd.get("title"),
                    stock: fd.has("stock"),
                    images: fd.has("images"),
                  }),
                });
                const json = await res.json();
                if (!res.ok) throw Error(json.error);
                router.push("/vendor/products/" + json.id);
                router.refresh();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Copy failed");
                setBusy(false);
              }
            }}
          >
            <div className="flex justify-between">
              <h2 className="text-lg font-semibold">{label}</h2>
              <button
                type="button"
                disabled={busy}
                aria-label={t("common.close")}
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <label className="block">
              {t("product.title")}
              <input
                name="title"
                minLength={3}
                maxLength={255}
                required
                className="mt-2 w-full rounded-md border border-line p-2"
                defaultValue={title.slice(0, 245) + (zh ? " (副本)" : " (Copy)")}
              />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="images" defaultChecked />
              {zh ? "复制图片" : "Include images"}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="stock" />
              {zh ? "复制库存数量" : "Include inventory quantities"}
            </label>
            <p className="whitespace-normal text-stone-600">
              {zh
                ? "副本保存为独立草稿，保留规格和价格，清空 SKU、条码及 Shopify 关联。"
                : "New draft with the same variants and prices. SKUs, barcodes and Shopify links are cleared."}
            </p>
            {error && (
              <p role="alert" className="whitespace-normal text-red-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-4">
              <button type="button" disabled={busy} onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </button>
              <button
                disabled={busy}
                className="rounded-md bg-[#103f27] px-4 py-2 text-white disabled:opacity-50"
              >
                {busy ? "…" : label}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
