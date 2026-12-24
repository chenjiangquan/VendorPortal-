"use client";

import Link from "next/link";
import { Bell, CheckCheck, Mail, MessageCircle, Package, ShoppingBag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PortalNotice } from "@/app/api/notifications/route";
import { useI18n } from "@/lib/i18n";
import { usePortalMessages } from "./LiveChatButton";

function key(item: PortalNotice) {
  return item.id ?? [item.href, item.category, item.status, item.at].join(":");
}

export function Notifications({role}: {role:string}) {
  const { t, language } = useI18n();
  const { inbox, support, openChat } = usePortalMessages();
  const panel = useRef<HTMLDivElement>(null);
  const [feed, setFeed] = useState<{user:string; items:PortalNotice[]}>();
  const [failed, setFailed] = useState(false);
  const [read, setRead] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/notifications?role=" + role, {signal:controller.signal});
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        setFeed(data);
        setFailed(false);
        try {
          const saved = JSON.parse(localStorage.getItem("notifications:" + data.user) || "[]");
          if (Array.isArray(saved)) setRead(saved);
        } catch { /* Storage may be disabled. */ }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void refresh();
    const timer = setInterval(refresh, 120000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [role]);

  const items = feed?.items ?? [];
  const unread = items.filter(item => !read.includes(key(item))).length;
  const count = unread + inbox + support;
  function mark(item?: PortalNotice) {
    if (!feed) return;
    const next = item ? [...new Set([key(item), ...read])].slice(0,100) : items.map(key);
    setRead(next);
    try { localStorage.setItem("notifications:" + feed.user, JSON.stringify(next)); } catch { /* In-memory only. */ }
  }
  const row = "flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left text-sm hover:bg-panel";
  const close = () => panel.current?.hidePopover();
  return <>
    <button popoverTarget="notifications" aria-label={t("notifications.title") + " (" + count + ")"} title={t("notifications.title")}
      className="relative rounded-md p-2 text-slate-700 hover:bg-panel">
      <Bell size={20}/>
      {count > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-700 px-1.5 text-xs font-semibold text-white">{count > 99 ? "99+" : count}</span>}
    </button>
    <div ref={panel} id="notifications" popover="auto" aria-label={t("notifications.title")}
      className="fixed inset-auto right-2 top-16 m-0 max-h-[min(70dvh,540px)] w-[min(390px,calc(100vw-16px))] overflow-y-auto rounded-lg border border-line bg-white text-ink shadow-xl md:right-8">
      <div className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-white p-4">
        <h2 className="font-semibold">{t("notifications.title")}</h2>
        {unread > 0 && <button onClick={() => mark()} className="flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline">
          <CheckCheck size={16}/>{t("notifications.read")}
        </button>}
      </div>
      {inbox > 0 && <Link className={row} onClick={close} href={"/"+role+"/messages"}><Mail size={17}/>{t("nav.messages")} ({inbox})</Link>}
      {support > 0 && (role === "vendor"
        ? <button className={row} onClick={() => { close(); openChat(); }}><MessageCircle size={17}/>{t("chat.vendor")} ({support})</button>
        : <Link className={row} onClick={close} href="/admin/messages"><MessageCircle size={17}/>{t("chat.vendor")} ({support})</Link>)}
      {failed && <p role="alert" className="p-4 text-sm text-red-700">{t("notifications.failed")}</p>}
      {!failed && !items.length && !count && <p className="p-6 text-center text-sm text-slate-500">{feed ? t("notifications.empty") : "..."}</p>}
      {items.map(item => {
        const Icon = item.category === "nav.orders" ? ShoppingBag : Package;
        const seen = read.includes(key(item));
        return <Link key={key(item)} href={item.href} prefetch={false} onClick={() => { mark(item); close(); }}
          className={row + (seen ? " text-slate-600" : " bg-emerald-50/50")}>
          <Icon size={18} className="shrink-0"/>
          <div className="min-w-0 flex-1 break-words">
            <div className={seen ? "" : "font-semibold"}>{t(item.category)}{item.status && " · " + t(item.status)}</div>
            <div>{item.title}</div>
            {item.reason && <div className="line-clamp-2 text-red-700">{item.reason}</div>}
            <time className="text-xs text-slate-500">{new Date(item.at).toLocaleString(language,{dateStyle:"short", timeStyle:"short"})}</time>
          </div>
          {!seen && <span className="size-2 shrink-0 rounded-full bg-red-600"/>}
        </Link>;
      })}
    </div>
  </>;
}
