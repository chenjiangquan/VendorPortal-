"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { CircleHelp, MessageCircle, X } from "lucide-react";
import { VendorChat } from "@/components/messages/Inbox";
import { useI18n } from "@/lib/i18n";

const PortalContext = createContext({ inbox: 0, support: 0, openChat: () => {} });
export const usePortalMessages = () => useContext(PortalContext);

export function PortalMessages({ role, enabled, children }: {
  role: "vendor" | "admin"; enabled: boolean; children: React.ReactNode;
}) {
  const { t } = useI18n();
  const [counts, setCounts] = useState({ inbox: 0, support: 0 });
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    async function update() {
      if (document.hidden) return;
      try {
        const response = await fetch(`/api/messages/${role}?task=unread&badges=1`, {cache:"no-store"});
        if (!response.ok) return;
        const data = await response.json();
        if (live) setCounts(data);
      } catch { /* Keep the last counts while offline. */ }
    }
    void update();
    const timer = setInterval(update, 30000);
    window.addEventListener("inbox-read",update);
    document.addEventListener("visibilitychange",update);
    return () => {
      live=false;
      clearInterval(timer);
      window.removeEventListener("inbox-read",update);
      document.removeEventListener("visibilitychange",update);
    };
  },[enabled,role]);
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    if (window.matchMedia("(pointer: fine)").matches) dialog.current?.querySelector("textarea")?.focus({preventScroll:true});
  },[open]);
  return <PortalContext.Provider value={{ ...counts, openChat: () => setOpen(true) }}>
    {children}
    {role==="vendor" && open &&
      <dialog ref={dialog} aria-labelledby="chat-title" onClose={()=>setOpen(false)}
        className="fixed inset-auto bottom-3 right-3 m-0 h-[min(640px,calc(100dvh-24px))] max-h-none w-[min(410px,calc(100vw-24px))] max-w-none overflow-hidden rounded-lg border border-line bg-white shadow-2xl backdrop:bg-black/10 sm:bottom-5 sm:right-5">
        <div className="flex h-full flex-col">
          <header className="flex items-center justify-between gap-2 border-b border-line p-3">
            <Link href="/vendor/help" onClick={()=>dialog.current?.close()} title={t("help.centre")} aria-label={t("help.centre")} className="rounded p-2 hover:bg-panel"><CircleHelp size={18}/></Link>
            <h2 id="chat-title" className="flex items-center gap-2 text-sm font-semibold">
              <span className="grid size-8 shrink-0 place-items-center bg-[#103f27] text-xs text-white">DSH</span>{t("chat.vendor")}
            </h2>
            <button onClick={()=>dialog.current?.close()} aria-label={t("common.close")} className="rounded p-2 hover:bg-panel"><X size={18}/></button>
          </header>
          <VendorChat/>
        </div>
      </dialog>}
  </PortalContext.Provider>;
}

export function LiveChatButton({ inline = false }: { inline?: boolean }) {
  const { t } = useI18n();
  const { openChat, support } = usePortalMessages();
  return (
    <button type="button" onClick={openChat}
      className={inline ? "relative inline-flex items-center gap-2 rounded p-2 text-emerald-800 hover:bg-emerald-50" : "relative inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-3 text-sm font-semibold text-white shadow-lg hover:bg-emerald-800 md:fixed md:bottom-5 md:right-5 md:z-40"}
      aria-haspopup="dialog" title={t("chat.title")} aria-label={t("chat.title")}>
      <MessageCircle size={20}/>
      <span className={inline ? "hidden sm:inline" : undefined}>{t("help.liveChat")}</span>
      {support>0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-700 px-1.5 text-xs text-white">{support}</span>}
    </button>
  );
}
