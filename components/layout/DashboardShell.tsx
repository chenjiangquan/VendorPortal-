import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { LiveChatButton } from "@/components/layout/LiveChatButton";
import { LanguageProvider } from "@/lib/i18n";

export function DashboardShell({ role, title, children, fullHeight = false }: { role: "admin" | "vendor"; title: string; children: React.ReactNode; fullHeight?: boolean }) {
  return (
    <LanguageProvider>
      <div className="min-h-screen bg-panel">
        <Sidebar role={role} />
        <div className={fullHeight ? "flex h-dvh flex-col overflow-hidden md:pl-64" : "md:pl-64"}>
          <Topbar title={title} role={role} inlineHelp={fullHeight} />
          <main className={fullHeight ? "min-h-0 flex-1" : "px-4 py-6 md:px-8"}>{children}</main>
        </div>
        {!fullHeight && <LiveChatButton />}
      </div>
    </LanguageProvider>
  );
}
