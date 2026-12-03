import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { LiveChatButton } from "@/components/layout/LiveChatButton";
import { LanguageProvider } from "@/lib/i18n";
import { canUseSupportInbox } from "@/lib/support-inbox";

export async function DashboardShell({ role, title, children, fullHeight = false }: { role: "admin" | "vendor"; title: string; children: React.ReactNode; fullHeight?: boolean }) {
  const supportInbox=role==="admin"&&await canUseSupportInbox();
  return (
    <LanguageProvider>
      <div className="min-h-screen bg-panel">
        <Sidebar role={role} supportInbox={supportInbox} />
        <div className={fullHeight ? "flex h-dvh flex-col overflow-hidden md:pl-64" : "md:pl-64"}>
          <Topbar title={title} role={role} inlineHelp={fullHeight} supportInbox={supportInbox} />
          <main className={fullHeight ? "min-h-0 flex-1" : "px-4 py-6 md:px-8"}>{children}</main>
        </div>
        {!fullHeight && <LiveChatButton />}
      </div>
    </LanguageProvider>
  );
}
