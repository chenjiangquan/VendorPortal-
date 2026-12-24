"use client";

import { ChevronDown, Globe } from "lucide-react";
import { isLanguage, languages, useI18n } from "@/lib/i18n";

export function LanguageSelect({ variant = "sidebar" }: { variant?: "sidebar" | "compact" | "login" }) {
  const { language, setLanguage, t } = useI18n();
  const compact = variant === "compact";
  const login = variant === "login";
  return (
    <label className={compact ? "block shrink-0 md:hidden" : login ? "block" : "mt-auto block pt-5"}>
      <span className={compact || login ? "sr-only" : "mb-2 block text-xs font-semibold text-slate-600"}>{t("nav.language")}</span>
      <span className={`relative flex h-10 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium hover:bg-panel focus-within:ring-2 focus-within:ring-emerald-800 ${login ? "max-sm:gap-1 max-sm:px-0 lg:text-base" : "border border-line shadow-sm"}`}>
        <Globe aria-hidden className={login ? "size-5" : "size-4 text-slate-600"} />
        {!compact && <span aria-hidden className="flex-1">{languages[language]}</span>}
        {!compact && <ChevronDown aria-hidden className="size-4" />}
        <select
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          title={t("nav.language")}
          value={language}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (isLanguage(next)) setLanguage(next);
          }}
        >
          {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </span>
    </label>
  );
}
