"use client";

import Link from "next/link";
import { ArrowRight, ChevronDown, MessageCircle } from "lucide-react";
import { usePortalMessages } from "@/components/layout/LiveChatButton";
import { useI18n } from "@/lib/i18n";

export function HelpCentre() {
  const {t}=useI18n();
  const {openChat}=usePortalMessages();
  const topics=[
    ["help.products","help.submit","product.addProduct","/vendor/products/new"],
    ["help.edits","product.changeRequestsHelp","nav.products","/vendor/products"],
    ["help.sales","finance.note","nav.finance","/vendor/finance"],
    ["help.buyers","help.reply","nav.messages","/vendor/messages"]
  ] as const;
  return <div className="max-w-4xl pb-16">
    <h2 className="mb-5 text-2xl font-semibold">{t("help.faq")}</h2>
    <section className="divide-y divide-line rounded-lg border border-line bg-white px-5">
      {topics.map(([question,text,link,href])=><details key={question} className="group py-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
          {t(question)}<ChevronDown className="shrink-0 group-open:rotate-180" size={18}/>
        </summary>
        <p className="my-3 text-sm leading-relaxed text-stone-600">{t(text)}</p>
        <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-800">{t(link)}<ArrowRight size={16}/></Link>
      </details>)}
    </section>
    <button className="mt-6 flex items-center gap-2 rounded-md bg-[#103f27] px-4 py-3 text-white" onClick={openChat}><MessageCircle size={18}/>{t("help.contact")}</button>
  </div>;
}
