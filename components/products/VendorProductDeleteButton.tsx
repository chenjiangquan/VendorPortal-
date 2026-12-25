"use client";

import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

export function VendorProductDeleteButton({ productId, draft }: { productId: string; draft: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);

  async function deleteProduct() {
    const confirmed = window.confirm(draft ? t("product.permanentDelete").replace("{count}", "1") : t("product.confirmDelete"));
    if (!confirmed) return;

    setLoading(true);
    const res = await fetch("/api/vendor/products/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft ? { productIds: [], draftIds: [productId] } : { productIds: [productId] })
    });
    const json = await res.json().catch(() => ({}));
    setLoading(false);

    if (!res.ok || json.failedCount) {
      toast.error(json.error ?? t("product.deleteFailed"));
      return;
    }

    toast.success(json.requestCount ? t("product.deleteRequestSubmitted") : t("product.deleted"));
    if (json.cleanupFailed) toast.warning(t("product.cleanupFailed"));
    router.push("/vendor/products");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={deleteProduct}
      disabled={loading}
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 shadow-sm transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? t("product.deleting") : t("product.deleteProduct")}
    </button>
  );
}
