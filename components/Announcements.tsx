"use client";
import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
type Post = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  vendor_id?: string | null;
  withdrawn_at?: string | null;
};

export function Announcements({
  posts,
  vendors,
  compact = false,
}: {
  posts: Post[];
  vendors?: { id: string; company_name: string }[];
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { language, t } = useI18n(),
    zh = language === "zh";
  const all = zh ? "所有商家" : "All vendors";
  async function save(payload: object, form?: HTMLFormElement) {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw Error();
      form?.reset();
      router.refresh();
      toast.success(zh ? "公告已更新" : "Announcements updated");
    } catch {
      toast.error(t("portal.unavailable"));
    } finally {
      setBusy(false);
    }
  }
  if (compact && !posts.length) return null;
  return (
    <section className="space-y-4">
      {vendors && (
        <form
          className="space-y-4 rounded-lg border border-line bg-white p-5 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              confirm(
                zh
                  ? "向所选商家发布这条站内公告？"
                  : "Publish this portal announcement to the selected audience?",
              )
            )
              void save(Object.fromEntries(new FormData(form)), form);
          }}
        >
          <h2 className="text-lg font-semibold">{zh ? "发布公告" : "New announcement"}</h2>
          <div className="flex flex-wrap gap-3">
            <select
              aria-label="Audience"
              name="vendor"
              defaultValue=""
              required
              className="max-w-full rounded-md border p-2"
            >
              <option disabled value="">
                {zh ? "选择接收范围" : "Choose audience"}
              </option>
              <option value="all">{all}</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.company_name}
                </option>
              ))}
            </select>
            <input
              className="min-w-0 flex-1 basis-64 rounded-md border p-2"
              name="title"
              required
              placeholder={zh ? "公告标题" : "Title"}
              maxLength={120}
            />
          </div>
          <textarea
            name="body"
            required
            maxLength={4000}
            rows={4}
            placeholder={zh ? "公告正文" : "Message"}
            className="w-full rounded-md border p-3"
          />
          <button disabled={busy} className="rounded-md bg-[#103f27] px-4 py-2 text-white">
            {zh ? "发布" : "Publish"}
          </button>
        </form>
      )}
      <div className="divide-y divide-line rounded-lg border border-line bg-white px-5">
        <div className="flex items-center justify-between py-4">
          <h2 className="font-semibold">{t("nav.announcements")}</h2>
          {compact && (
            <Link className="text-sm text-emerald-900" href="/vendor/announcements">
              {t("overview.all")}
            </Link>
          )}
        </div>
        {!posts.length && (
          <p className="py-6 text-sm text-stone-500">{zh ? "暂无公告" : "No announcements"}</p>
        )}
        {posts.map((p) => (
          <details key={p.id} open={!compact} className="py-3">
            <summary className="cursor-pointer break-words font-medium">
              {p.title}{" "}
              <span className="text-xs font-normal text-stone-500">
                {new Date(p.created_at).toISOString().slice(0, 10)}
              </span>
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{p.body}</p>
            {vendors && (
              <div className="mt-3 flex justify-between gap-2 text-xs text-stone-600">
                <span>
                  {p.vendor_id
                    ? (vendors.find((v) => v.id === p.vendor_id)?.company_name ?? p.vendor_id)
                    : all}
                </span>
                {p.withdrawn_at ? (
                  zh ? (
                    "已撤回"
                  ) : (
                    "Withdrawn"
                  )
                ) : (
                  <button
                    disabled={busy}
                    className="text-red-700"
                    onClick={() => {
                      if (confirm(zh ? "撤回公告？" : "Withdraw announcement?"))
                        void save({ withdraw: p.id });
                    }}
                  >
                    {zh ? "撤回" : "Withdraw"}
                  </button>
                )}
              </div>
            )}
          </details>
        ))}
      </div>
    </section>
  );
}
