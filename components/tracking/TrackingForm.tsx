"use client";

import { Send } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export function TrackingForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { t } = useI18n();

  async function submit(formData: FormData) {
    const payload = { ...Object.fromEntries(formData.entries()), vendor_order_id: orderId };
    const res = await fetch("/api/vendor/tracking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? t("tracking.failed"));
      return;
    }
    toast.success(t("tracking.sent"));
    router.refresh();
  }

  return (
    <form action={submit} className="rounded-lg border border-line bg-white p-5">
      <h3 className="font-semibold">{t("tracking.title")}</h3>
      <p className="mt-1 text-sm text-slate-500">{t("tracking.help")}</p>
      <div className="mt-4 grid gap-3">
        <input name="carrier" placeholder={t("tracking.carrier")} required className="focus-ring rounded-md border border-line px-3 py-2" />
        <input name="tracking_number" placeholder={t("tracking.number")} required className="focus-ring rounded-md border border-line px-3 py-2" />
        <input name="tracking_url" placeholder={t("tracking.url")} className="focus-ring rounded-md border border-line px-3 py-2" />
        <textarea name="note" placeholder={t("tracking.note")} rows={3} className="focus-ring rounded-md border border-line px-3 py-2" />
      </div>
      <button className="mt-4 inline-flex items-center gap-2 rounded-md bg-ink px-4 py-2 text-sm font-semibold text-white"><Send className="h-4 w-4" />{t("tracking.title")}</button>
    </form>
  );
}
