import { signOut } from "@/lib/auth";
import { TranslatedText } from "@/components/ui/TranslatedText";
import { LiveChatButton } from "./LiveChatButton";
import { LanguageSelect } from "./LanguageSelect";
import { Factory, LogOut, Mail } from "lucide-react";
import { Notifications } from "./Notifications";
import type { TranslationKey } from "@/lib/i18n";

const titles = new Map<string, TranslationKey>([
  ["Sales markets","nav.markets"], ["Team","nav.team"], ["Announcements","nav.announcements"],
  ["Inventory","nav.inventory"], ["Import products","nav.import"],
  ["Contact Us", "help.contact"], ["Finance", "nav.finance"], ["Help Centre", "help.centre"],
  ["Products", "nav.products"], ["Messages", "nav.messages"], ["Add Product", "product.addProduct"],
  ["Vendors", "nav.vendors"], ["Orders", "nav.orders"], ["Tracking", "nav.tracking"],
  ["Settings", "nav.settings"], ["Change Password", "nav.changePassword"]
]);

export function Topbar({ title, role, inlineHelp = false, supportInbox=false }: { title: string; role: string; inlineHelp?: boolean; supportInbox?:boolean }) {
  const titleKey = titles.get(title);
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
      <div className="flex min-h-16 items-center justify-between gap-2 px-3 py-2 md:px-8">
        <div className="ml-10 flex min-w-0 items-center gap-3 md:ml-0">
          {role==="vendor" && <Factory className="hidden shrink-0 text-[#103f27] md:block" size={21}/>}
          <h1 className="min-w-0 break-words text-base font-semibold text-ink md:text-lg">{titleKey ? <TranslatedText translationKey={titleKey} fallback={title} /> : title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-1 md:gap-3">
        <LanguageSelect variant="compact" />
        <Notifications role={role}/>
        {inlineHelp ? role==="vendor" && <LiveChatButton inline /> : (role==="vendor"||supportInbox) && <a href={`/${role}/messages`} className="p-2 text-slate-700 md:hidden"><Mail aria-hidden size={19}/><span className="sr-only"><TranslatedText translationKey="nav.messages" fallback="Messages"/></span></a>}
        <form action={signOut}>
          <button className="rounded-xl border border-line bg-white px-2 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-panel sm:px-4">
            <LogOut aria-hidden size={18} className="sm:hidden"/>
            <span className="max-sm:sr-only"><TranslatedText translationKey="common.signOut" fallback="Sign out" /></span>
          </button>
        </form>
        </div>
      </div>
    </header>
  );
}
