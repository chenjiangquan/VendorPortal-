"use client";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";

type Job = {
  id: string;
  created_at: string;
  due: string;
  state: string;
  attempts: number;
  detail: string;
  kind: string;
  vendor_products: { title: string };
  vendors: { company_name: string };
};
const button =
  "rounded-md border border-line bg-white px-3 py-2 text-sm disabled:opacity-50 aria-pressed:bg-ink aria-pressed:text-white";
export function Monitor() {
  const zh = useI18n().language === "zh";
  const [page, setPage] = useState(0),
    [filter, select] = useState(""),
    [q, search] = useState(""),
    [rev, refresh] = useState(0),
    [busy, wait] = useState(false);
  const [result, set] = useState<{ data: Job[]; count: number }>({ data: [], count: 0 });
  const labels: Record<string, string> = {
    "": zh ? "全部" : "All",
    failed: zh ? "失败" : "Failed",
    queued: zh ? "等待中" : "Queued",
    running: zh ? "同步中" : "Running",
    done: zh ? "已完成" : "Completed",
  };
  useEffect(() => {
    let stop = false;
    async function load() {
      const res = await fetch("/api/admin/sync?page=" + page + "&state=" + filter).catch(() => null);
      if (!res?.ok) return toast.error(zh ? "无法加载" : "Load failed");
      const json = await res.json();
      if (!stop) set(json);
    }
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [page, filter, rev, zh]);
  const rows = result.data.filter((r) =>
    [r.vendor_products.title, r.vendors.company_name, r.detail]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  const failed = rows.filter((r) => r.state === "failed").map((r) => r.id);
  async function retry(ids: string[]) {
    if (!confirm((zh ? "重试任务数：" : "Retry jobs: ") + ids.length)) return;
    wait(true);
    try {
      const res = await fetch("/api/admin/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids),
      });
      if (!res.ok) throw Error();
      const { count } = await res.json();
      toast.info((zh ? "已排队（跳过过期任务）" : "Queued (stale jobs skipped) ") + count + "/" + ids.length);
      refresh((v) => v + 1);
    } catch {
      toast.error(zh ? "重试失败" : "Retry failed");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-4 text-sm">
      <h2 className="text-xl font-semibold">{zh ? "Shopify 同步中心" : "Shopify sync centre"}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {Object.entries(labels).map(([key, name]) => (
          <button
            key={key}
            className={button}
            aria-pressed={filter === key}
            onClick={() => {
              setPage(0);
              select(key);
            }}
          >
            {name}
          </button>
        ))}
        <input
          type="search"
          className={button}
          placeholder={zh ? "本页产品、商家、原因" : "Search this page"}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <button className={button} disabled={busy || !failed.length} onClick={() => retry(failed)}>
          {zh ? "重试本页失败任务" : "Retry page failures"} ({failed.length})
        </button>
        <button title={zh ? "刷新" : "Refresh"} onClick={() => refresh((v) => v + 1)}>
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full text-left">
          <thead className="bg-panel">
            <tr>
              {(zh
                ? ["产品 / 商家", "操作", "状态", "尝试", "时间", "详情"]
                : ["Product / vendor", "Task", "Status", "Attempts", "Time", "Details"]
              ).map((k) => (
                <th className="p-3" key={k}>
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line [&>td]:p-3">
                <td>
                  {r.vendor_products.title}
                  <small className="block text-slate-500">{r.vendors.company_name}</small>
                </td>
                <td>{r.kind}</td>
                <td className={r.state === "failed" ? "text-red-700" : ""}>{labels[r.state]}</td>
                <td>{r.attempts}/4</td>
                <td>{new Date(r.state === "queued" ? r.due : r.created_at).toLocaleString()}</td>
                <td className="max-w-xs break-words">
                  {r.detail}{" "}
                  {r.state === "failed" && (
                    <button className={button} disabled={busy} onClick={() => retry([r.id])}>
                      {zh ? "重试" : "Retry"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center">{zh ? "暂无任务" : "No jobs"}</p>}
      </div>
      <div className="flex items-center gap-3">
        <button className={button} disabled={!page} onClick={() => setPage(page - 1)}>
          ‹
        </button>
        {page + 1} / {Math.max(1, Math.ceil(result.count / 50))} ({result.count})
        <button
          className={button}
          disabled={(page + 1) * 50 >= result.count}
          onClick={() => setPage(page + 1)}
        >
          ›
        </button>
      </div>
    </div>
  );
}
