import { signOut } from "@/lib/auth";
import { TranslatedText } from "@/components/ui/TranslatedText";
import { LiveChatButton } from "./LiveChatButton";
import { LanguageSelect } from "./LanguageSelect";
import { Mail } from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";

const titles = new Map<string, TranslationKey>([
  ["Products", "nav.products"], ["Messages", "nav.messages"], ["Add Product", "product.addProduct"],
  ["Vendors", "nav.vendors"], ["Orders", "nav.orders"], ["Tracking", "nav.tracking"],
  ["Settings", "nav.settings"], ["Change Password", "nav.changePassword"]
]);

export function Topbar({ title, role, inlineHelp = false, supportInbox=false }: { title: string; role: string; inlineHelp?: boolean; supportInbox?:boolean }) {
  const titleKey = titles.get(title);
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
      <div className="flex min-h-16 items-center justify-between gap-2 px-3 py-2 md:px-8">
        <div className="min-w-0 break-words">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{role}</p>
          <h1 className="text-xl font-semibold text-ink">{titleKey ? <TranslatedText translationKey={titleKey} fallback={title} /> : title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-1 md:gap-3">
        <LanguageSelect variant="compact" />
        {inlineHelp ? <LiveChatButton inline /> : (role==="vendor"||supportInbox) && <a href={`/${role}/messages`} className="p-2 text-slate-700 md:hidden"><Mail aria-hidden size={19}/><span className="sr-only"><TranslatedText translationKey="nav.messages" fallback="Messages"/></span></a>}
        <form action={signOut}>
          <button className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-panel">
            <TranslatedText translationKey="common.signOut" fallback="Sign out" />
          </button>
        </form>
        </div>
      </div>
    </header>
  );
}
