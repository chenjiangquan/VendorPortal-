"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { History, Pause } from "lucide-react";

async function post(body: object) {
  const res = await fetch("/api/admin/order-assignment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Sync failed");
  return data;
}
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
const key = "dsh-order-history";
const initial = { checked: 0, unmatched: 0, next: null as string | null };
export function HistorySync() {
  const router = useRouter();
  const [progress, setProgress] = useState(initial);
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);
  useEffect(() => {
    const saved = sessionStorage.getItem(key);
    if (saved) setProgress(JSON.parse(saved));
    return () => {
      stop.current = true;
    };
  }, []);
  async function run() {
    if (
      !progress.next &&
      !confirm(
        "Import all Shopify orders and recalculate vendor totals? Historical email alerts will be suppressed.",
      )
    )
      return;
    stop.current = false;
    setBusy(true);
    let state = progress.next ? progress : initial;
    try {
      do {
        const page = await post({ history: true, after: state.next });
        state = {
          checked: state.checked + page.checked,
          unmatched: state.unmatched + page.unmatched,
          next: page.next,
        };
        setProgress(state);
        if (state.next) sessionStorage.setItem(key, JSON.stringify(state));
        else sessionStorage.removeItem(key);
      } while (state.next && !stop.current);
      if (!state.next) toast.success("Order history synced.");
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
      router.refresh();
    }
  }
  return (
    <>
      <button
        className={button}
        onClick={() => {
          if (busy) stop.current = true;
          else void run();
        }}
      >
        {busy ? <Pause size={16} /> : <History size={16} />}
        {busy ? "Pause after batch" : progress.next ? "Resume history" : "Sync all Shopify orders"}
      </button>
      {(progress.checked > 0 || busy) && (
        <span role="status" className="text-sm">
          {progress.checked} orders checked · {progress.unmatched} unmatched items
        </span>
      )}
    </>
  );
}

type Vendor = { id: string; company_name: string };
export function Assignment({
  gid,
  line,
  previous,
  name,
  description,
  vendors,
}: {
  gid: string;
  line: string;
  previous: string | null;
  name: string;
  description: string;
  vendors: Vendor[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const selected = vendors.find((v) => v.id === target);
  return (
    <form
      className="flex flex-wrap items-center gap-3 border-b border-line bg-white p-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          !selected ||
          !confirm(
            description +
              "\n" +
              name +
              " → " +
              selected.company_name +
              "\nRecalculate vendor sales and commissions?",
          )
        )
          return;
        setBusy(true);
        try {
          await post({ gid, line, target, previous });
          setTarget("");
          toast.success("Assignment updated.");
          router.refresh();
        } catch (err) {
          toast.error(String(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="min-w-0 flex-1 basis-60 break-words">
        {description}
        <div className="text-xs text-slate-600">{name}</div>
      </div>
      <select
        aria-label={"Vendor for " + description}
        className="w-64 max-w-full rounded-md border border-line p-2"
        disabled={busy}
        required
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      >
        <option value="">Select vendor</option>
        {vendors
          .filter((v) => v.id !== previous)
          .map((v) => (
            <option value={v.id} key={v.id}>
              {v.company_name}
            </option>
          ))}
      </select>
      <button className={button} disabled={busy || !selected}>
        {busy ? "Saving…" : previous ? "Reassign" : "Assign"}
      </button>
    </form>
  );
}
