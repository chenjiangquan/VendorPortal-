"use client";

import { MessageCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export const whatsappUrl = "https://wa.me/447521530350";

export function LiveChatButton({ inline = false }: { inline?: boolean }) {
  const { t } = useI18n();

  return (
    <a
      href={whatsappUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={inline ? "inline-flex items-center gap-2 rounded px-2 py-2 text-sm text-emerald-700 hover:bg-emerald-50" : "fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-900/20 transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"}
      title={t("help.liveChat")}
      aria-label={t("help.liveChat")}
    >
      <MessageCircle className="h-5 w-5" />
      <span className={inline ? "hidden sm:inline" : undefined}>{t("help.liveChat")}</span>
    </a>
  );
}
