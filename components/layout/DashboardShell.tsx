import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { LiveChatButton, PortalMessages } from "@/components/layout/LiveChatButton";
import { LanguageProvider } from "@/lib/i18n";
import { canUseSupportInbox } from "@/lib/support-inbox";

export async function DashboardShell({ role, title, children, whiteBackground = false, fullHeight = false }: { role: "admin" | "vendor"; title: string; children: React.ReactNode; whiteBackground?: boolean; fullHeight?: boolean }) {
  const supportInbox=role==="admin"&&await canUseSupportInbox();
  const showChat=role==="vendor" && !fullHeight;
  return (
    <LanguageProvider>
      <PortalMessages role={role} enabled={role==="vendor" || supportInbox}>
      <div className={whiteBackground ? "min-h-screen bg-white" : "min-h-screen bg-panel"}>
        <Sidebar role={role} supportInbox={supportInbox} />
        <div className={fullHeight ? "flex h-dvh flex-col overflow-hidden md:pl-64" : showChat ? "max-md:flex max-md:h-dvh max-md:flex-col md:pl-64" : "md:pl-64"}>
          <Topbar title={title} role={role} inlineHelp={fullHeight} supportInbox={supportInbox} />
          <main className={fullHeight ? "min-h-0 flex-1" : "px-4 py-6 md:px-8"+(showChat?" max-md:flex-1 max-md:overflow-y-auto":"")}>{children}</main>
          {showChat && <div className="flex justify-end border-t border-line bg-white px-4 py-2 md:contents"><LiveChatButton /></div>}
        </div>
      </div>
      </PortalMessages>
    </LanguageProvider>
  );
}
