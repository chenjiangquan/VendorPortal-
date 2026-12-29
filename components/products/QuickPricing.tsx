"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { currencies } from "@/lib/market-pricing";

type Coverage = { counts: Record<string, number>; total: number; legacy: number };
const path = "/api/vendor/markets/quotes";
async function read(url: string) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw Error();
  return res.json();
}
export function useCoverage() {
  const zh = useI18n().language === "zh";
  const [data, set] = useState<Coverage>();
  const [failed, fail] = useState(false);
  const router = useRouter();
  const [rev, setRev] = useState(0);
  const reload = useCallback(() => setRev((x) => x + 1), []);
  useEffect(() => {
    let active = true;
    fail(false);
    set(undefined);
    read(path)
      .then((d) => {
        if (active) set(d);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [rev]);
  return {
    data,
    reload,
    start: (code: string) => router.push("/vendor/products/bulk?country=" + code),
    status: failed ? (zh ? "加载失败" : "Load failed") : zh ? "加载中…" : "Loading…",
  };
}
const button = "rounded-md border border-line px-3 py-2 text-sm disabled:opacity-50";
const primary = button + " bg-[#103f27] text-white";
type Props = {
  targets: string[];
  coverage: ReturnType<typeof useCoverage>;
  close: () => void;
};
export function PricingDialog({ targets, coverage, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { language } = useI18n(),
    zh = language === "zh",
    names = new Intl.DisplayNames(language, { type: "region" });
  const { start, data } = coverage;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="market-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-auto rounded-lg p-5 text-sm text-ink backdrop:bg-black/40"
    >
      <h2 id="market-title" className="mb-2 text-lg font-semibold">
        {zh ? "已开启新的销售国家" : "New markets enabled"}
      </h2>
      <p className="mb-4 text-slate-600">
        {zh
          ? "仅新增缺失的报价，已有报价不变。未报价的商品不会在该国销售。"
          : "Only missing quotes are added. Existing quotes stay unchanged. Unpriced products remain unavailable in this market."}
      </p>
      {!data && (
        <button className={button} onClick={coverage.reload}>
          {coverage.status} · {zh ? "刷新" : "Refresh"}
        </button>
      )}
      {data &&
        targets.map((code) => {
          const count = data.total - (data.counts[code] ?? 0);
          return (
            <div
              key={code}
              className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-3"
            >
              <strong>
                {names.of(code)} · {currencies[code]}
              </strong>
              <span>
                {zh ? "待报价" : "Missing"} {count} / {data.total}
              </span>
              {count > 0 && (
                <button className={primary} onClick={() => start(code)}>
                  {zh ? "立即设置价格" : "Set prices now"}
                </button>
              )}
            </div>
          );
        })}
      <div className="mt-3 text-right">
        <button className={button} onClick={close}>
          {zh ? "稍后设置" : "Set up later"}
        </button>
      </div>
    </dialog>
  );
}
