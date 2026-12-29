"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Boxes, ChevronDown, CircleHelp, Home, KeyRound, LoaderCircle, Mail, Menu, Package, Settings, Store, Truck, Wallet, X } from "lucide-react";
import { usePortalMessages } from "./LiveChatButton";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { LanguageSelect } from "./LanguageSelect";
import { Globe, Megaphone, Users, RefreshCw } from "lucide-react";

const adminItems = [
  { href: "/admin", labelKey: "nav.dashboard", icon: Home },
  { href: "/admin/vendors", labelKey: "nav.vendors", icon: Store },
  { href: "/admin/products", labelKey: "nav.newProducts", icon: Package },
  { href: "/admin/products/edit-requests", labelKey: "nav.editRequests", icon: Package },
  { href: "/admin/products/delete-requests", labelKey: "nav.deleteRequests", icon: Package },
  { href: "/admin/sync", labelKey: "sync", icon: RefreshCw },
  { href: "/admin/orders", labelKey: "nav.orders", icon: Boxes },
  { href: "/admin/finance", labelKey: "nav.finance", icon: Wallet },
  { href: "/admin/announcements", labelKey: "nav.announcements", icon: Megaphone },
  { href: "/admin/messages", labelKey: "nav.messages", icon: Mail },
  { href: "/admin/tracking", labelKey: "nav.tracking", icon: Truck },
  { href: "/admin/settings", labelKey: "nav.settings", icon: Settings },
  { href: "/admin/change-password", labelKey: "nav.changePassword", icon: KeyRound }
];

type SidebarCounts = {
  newProducts: number;
  editRequests: number;
  deleteRequests: number;
};

const vendorItems = [
  { href: "/vendor", labelKey: "nav.dashboard", icon: Home },
  { href: "/vendor/products", labelKey: "nav.products", icon: Package },
  { href: "/vendor/orders", labelKey: "nav.orders", icon: Boxes },
  { href: "/vendor/messages", labelKey: "nav.messages", icon: Mail },
  { href: "/vendor/markets", labelKey: "nav.markets", icon: Globe },
  { href: "/vendor/finance", labelKey: "nav.finance", icon: Wallet },
  { href: "/vendor/announcements", labelKey: "nav.announcements", icon: Megaphone },
  { href: "/vendor/team", labelKey: "nav.team", icon: Users },
];

function Pending() {
  const {pending}=useLinkStatus();
  return pending ? <LoaderCircle aria-label="Loading" className="ml-auto animate-spin" size={16}/> : null;
}

export function Sidebar({ role, supportInbox=false }: { role: "admin" | "vendor"; supportInbox?:boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [intent,setIntent] = useState("");
  useEffect(()=>{
    if (!intent || intent===pathname) return;
    const timer = setTimeout(()=>router.prefetch(intent),120);
    return ()=>clearTimeout(timer);
  },[intent,pathname,router]);
  const { t,language } = useI18n();
  const items = role === "admin" ? adminItems.filter(item=>item.href!=="/admin/messages"||supportInbox) : vendorItems;
  const inboxPath=`/${role}/messages`;
  const [counts, setCounts] = useState<SidebarCounts>({ newProducts: 0, editRequests: 0, deleteRequests: 0 });
  const { inbox, support } = usePortalMessages();
  const unread = inbox + (role === "admin" ? support : 0);
  const [expanded,setExpanded] = useState(false);

  useEffect(() => {
    if (role !== "admin") return;
    let cancelled = false;
    const cached = window.sessionStorage.getItem("admin-sidebar-counts");
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as { counts: SidebarCounts; createdAt: number };
        if (Date.now() - parsed.createdAt < 10_000) {
          setCounts(parsed.counts);
          return;
        }
      } catch {
        window.sessionStorage.removeItem("admin-sidebar-counts");
      }
    }
    fetch("/api/admin/sidebar-counts", { cache: "no-store" })
      .then((res) => res.ok ? res.json() : null)
      .then((json) => {
        if (!cancelled && json) {
          setCounts(json);
          window.sessionStorage.setItem("admin-sidebar-counts", JSON.stringify({ counts: json, createdAt: Date.now() }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [role]);

  return (
    <>
    <button aria-expanded={expanded} aria-label={expanded?t("common.close"):t("nav.menu")} className="fixed left-2 top-3 z-[60] p-2 md:hidden" onClick={()=>setExpanded(!expanded)}>
      {expanded?<X className="text-white" size={21}/>:<Menu size={21}/>}
    </button>
    {expanded && <button tabIndex={-1} className="fixed inset-0 z-40 bg-black/20 md:hidden" aria-label={t("common.close")} onClick={()=>setExpanded(false)}/>}
    <aside className={cn("fixed inset-y-0 left-0 z-50 w-64 flex-col overflow-y-auto bg-[#1a1a1a] text-white px-4 py-4 md:flex",expanded?"flex":"hidden")}>
      <Link href={`/${role}`} className="flex items-center gap-2 pl-8 text-lg font-semibold text-white md:pl-2">
        <span className="grid size-9 place-items-center bg-[#103f27] text-sm font-bold text-white">DSH</span>Vendor Portal
      </Link>
      <nav className="mt-6 space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          if (item.href === "/vendor/products") return (
            <details key={item.href} open={pathname.startsWith(item.href)} className="group text-sm text-white">
              <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2.5 font-medium hover:bg-[#333333]">
                <Package size={18}/>{t("nav.products")}<ChevronDown size={16} className="ml-auto group-open:rotate-180"/>
              </summary>
              {([["","nav.upload"],["/inventory","nav.inventory"]] as const).map(([path,label])=>
                <Link key={path} href={item.href+path} prefetch={false} onClick={()=>setExpanded(false)}
                  className={cn("flex items-center gap-2 rounded-lg py-2 pl-10 pr-3 hover:bg-[#333333]",pathname===item.href+path&&"bg-[#404040] font-semibold text-white")}>
                  {t(label)}<Pending/>
                </Link>)}
            </details>
          );
          const exactOnly = item.href === `/${role}` || item.href === "/admin/products";
          const active = pathname === item.href || (!exactOnly && pathname.startsWith(`${item.href}/`));
          const count = item.href === inboxPath ? unread : getAdminMenuCount(item.href, counts);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              onMouseEnter={()=>{if(role==="vendor")setIntent(item.href);}}
              onMouseLeave={()=>setIntent("")}
              onClick={()=>setExpanded(false)}
              className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white hover:bg-[#333333]", active && "bg-[#404040] font-semibold text-white hover:bg-[#454545]")}
            >
              <Icon className="size-[18px] shrink-0" />
              <span>{item.labelKey==="sync"?(language==="zh"?"同步中心":"Sync centre"):t(item.labelKey as any)}</span>
              {role==="vendor" && <Pending/>}
              {count > 0 && (
                <span className={cn("ml-auto rounded-full px-2 py-0.5 text-xs font-semibold", item.href === inboxPath ? "bg-[#b91c1c] text-white" : "bg-slate-100 text-slate-700")}>
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </Link>
          );
        })}
        {role==="vendor" && <details open={pathname==="/vendor/help"||pathname==="/vendor/contact"} className="group border-t border-white/15 pt-2 text-sm text-white">
          <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2.5 font-medium hover:bg-[#333333]">
            <CircleHelp size={18}/>{t("help.liveChat")}<ChevronDown size={16} className="ml-auto group-open:rotate-180"/>
          </summary>
          {(["contact","help"] as const).map(page=>
            <Link key={page} href={"/vendor/"+page} onClick={()=>setExpanded(false)}
              className={cn("flex items-center rounded-lg py-2 pl-10 pr-3 hover:bg-[#333333]",pathname==="/vendor/"+page && "bg-[#404040] font-semibold text-white")}>
              {t(page==="contact"?"help.contact":"help.centre")}<Pending/>
            </Link>)}
        </details>}
        {role==="vendor"&&<Link href="/vendor/change-password" onClick={()=>setExpanded(false)}
          className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white hover:bg-[#333333]",pathname==="/vendor/change-password" && "bg-[#404040] text-white")}>
          <KeyRound size={18}/>{t("nav.changePassword")}<Pending/>
        </Link>}
      </nav>
      <LanguageSelect />
    </aside>
    </>
  );
}

function getAdminMenuCount(href: string, counts: SidebarCounts) {
  if (href === "/admin/products") return counts.newProducts;
  if (href === "/admin/products/edit-requests") return counts.editRequests;
  if (href === "/admin/products/delete-requests") return counts.deleteRequests;
  return 0;
}
