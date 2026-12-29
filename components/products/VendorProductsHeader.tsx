"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const ImportProducts = dynamic(
  () => import("@/app/vendor/products/import/ImportProducts").then((m) => m.ImportProducts),
  { loading: () => <progress /> },
);

const FILTERS = [
  ["active", "product.filterAll"],
  ["draft", "product.filterDraft"],
  ["submitted", "product.filterSubmitted"],
  ["approved", "product.filterApproved"],
  ["rejected", "product.filterRejected"],
  ["shopify_draft", "product.filterLive"],
  ["archived", "product.filterArchived"],
] as const;

export function VendorProductsHeader({
  vendor,
  counts,
  activeStatus,
  sort,
  direction,
}: {
  vendor: string;
  counts: { draft: number; submitted: number };
  activeStatus: string;
  sort?: string;
  direction?: string;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1">
        {FILTERS.map(([value, labelKey]) => (
          <Link
            key={value}
            href={statusHref(value, sort, direction)}
            aria-current={activeStatus === value ? "page" : undefined}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line px-3 py-1 text-sm font-medium ${activeStatus === value ? "bg-neutral-200 text-neutral-950" : "text-neutral-600 hover:bg-neutral-100"}`}
          >
            {t(labelKey)}
            {(value === "draft" || value === "submitted") && counts[value] > 0 && (
              <span className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs tabular-nums ${activeStatus === value ? "bg-neutral-700 text-white" : "bg-neutral-200 text-neutral-800"}`}>
                {counts[value]}
              </span>
            )}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => {
            setOpen(true);
            dialog.current?.showModal();
          }}
          className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-sm! font-medium!"
        >
          <Upload size={16} />
          {t("nav.import")}
        </button>
        <dialog
          ref={dialog}
          aria-labelledby="import-title"
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => {
            setOpen(false);
            router.refresh();
          }}
          className="m-auto max-h-[90dvh] w-[min(880px,94vw)] overflow-auto rounded-lg bg-white text-ink shadow-xl backdrop:bg-black/40"
        >
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-5 py-3">
            <h2 id="import-title" className="text-lg font-semibold">
              {t("nav.import")}
            </h2>
            <button
              disabled={busy}
              className="rounded p-2 hover:bg-panel disabled:opacity-40"
              aria-label={t("common.close")}
              onClick={() => dialog.current?.close()}
            >
              <X size={19} />
            </button>
          </header>
          <div className="p-5">{open && <ImportProducts vendor={vendor} onBusy={setBusy} />}</div>
        </dialog>
        <Link
          href="/vendor/products/new"
          className="inline-flex items-center justify-center rounded-lg bg-neutral-800 px-3 py-1.5 text-sm font-semibold text-white shadow-sm"
        >
          {t("product.addProduct")}
        </Link>
      </div>
    </div>
  );
}

function statusHref(status: string, sort?: string, direction?: string) {
  const params = new URLSearchParams();
  if (status !== "active") params.set("status", status);
  if (sort) params.set("sort", sort);
  if (direction) params.set("direction", direction);
  const query = params.toString();
  return query ? `/vendor/products?${query}` : "/vendor/products";
}
