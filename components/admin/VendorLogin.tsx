"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function VendorLogin({ email, reset }: { email: string; reset: () => Promise<boolean> }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  async function send() {
    if (!window.confirm(t("account.reset") + ": " + email + "?")) return;
    setState("busy");
    setState(await reset().catch(() => false) ? "sent" : "failed");
  }
  return <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4 text-sm">
    <div className="mr-auto break-all"><span className="block text-slate-500">{t("account.email")}</span>{email}</div>
    {state === "failed" && <span role="alert" className="text-red-700">{t("account.failed")}</span>}
    <button type="button" disabled={state === "busy" || state === "sent"} onClick={send}
      className="flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:bg-panel disabled:opacity-60">
      <KeyRound size={16}/>{t(state === "sent" ? "account.sent" : "account.reset")}
    </button>
  </div>;
}
