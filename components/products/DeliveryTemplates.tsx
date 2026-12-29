"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { enabledMarkets, type Settings } from "@/lib/market-pricing";
import { useCoverage, PricingDialog } from "./QuickPricing";
import { MarketSettings } from "./MarketPricing";

export const control = "rounded-md border border-line bg-white px-3 py-2 text-sm disabled:opacity-50";
export const primary = "rounded-md bg-[#103f27] px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
export async function send(body: unknown) {
  const res = await fetch("/api/vendor/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
export function Progress({ batch, onDone }: { batch: string; onDone?: () => void }) {
  const router = useRouter(),
    zh = useI18n().language === "zh";
  const [states, change] = useState<string[]>([]);
  const [current, select] = useState(batch);
  useEffect(() => {
    if (!batch)
      fetch("/api/vendor/batch?batch=latest")
        .then((r) => r.json())
        .then((data) => select(data.batch ?? ""))
        .catch(() => {});
  }, [batch]);
  useEffect(() => {
    if (!current) return;
    let stop = false;
    let pending = !!batch;
    async function poll() {
      const res = await fetch("/api/vendor/batch?batch=" + current).catch(() => null);
      if (stop || !res?.ok) return;
      const items: string[] = await res.json();
      change(items);
      if (items.every((x) => x === "done" || x === "failed")) {
        stop = true;
        if (pending) {
          router.refresh();
          onDone?.();
        }
      } else pending = true;
    }
    void poll();
    const interval = setInterval(() => {
      if (!stop) void poll();
    }, 5000);
    return () => {
      stop = true;
      clearInterval(interval);
    };
  }, [batch, current, router, onDone]);
  if (!current || !states.length) return null;
  const failed = states.filter((x) => x === "failed").length,
    done = states.filter((x) => x === "done").length;
  return (
    <div role="status" className="my-3 flex flex-wrap items-center gap-3 text-sm">
      {zh ? "最近一次批量操作" : "Latest batch"}
      <progress className="accent-emerald-900" max={states.length || 1} value={done + failed} />
      {zh ? "已完成" : "Completed"} {done}/{states.length}{" "}
      {done + failed < states.length && (
        <span>
          {zh ? "处理中" : "Processing"}: {states.length - done - failed}
        </span>
      )}
      {failed > 0 && (
        <span className="text-red-700">
          {zh ? "未完成，请联系平台" : "Failed, contact support"}: {failed}
        </span>
      )}
    </div>
  );
}
export function DeliverySettings({ initial }: { initial: Settings }) {
  const [settings, set] = useState(initial);
  const coverage = useCoverage();
  const [batch, track] = useState("");
  const [targets, open] = useState<string[]>([]);
  return (
    <>
      {batch && <Progress key={batch} batch={batch} onDone={coverage.reload} />}
      <MarketSettings
        initial={settings}
        coverage={coverage}
        onSaved={(next) => {
          const added = enabledMarkets(next).filter((k) => !settings[k]?.enabled);
          set(next);
          if (added.length) open(added);
        }}
      />
      {(!!targets.length || !!coverage.target) && (
        <PricingDialog
          targets={targets}
          coverage={coverage}
          settings={settings}
          close={() => {
            open([]);
            coverage.start("");
          }}
          submit={async (changes) => track((await send({ action: "save", changes })).batch)}
        />
      )}
    </>
  );
}
