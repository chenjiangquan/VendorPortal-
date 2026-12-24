"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import { useI18n, type TranslationKey } from "@/lib/i18n";
import { supportTopics } from "@/lib/support-topics";

const labels: Record<keyof typeof supportTopics, TranslationKey> = {
  products:"nav.products", orders:"nav.orders", finance:"nav.finance", account:"contact.account", other:"contact.other"
};

export function ContactForm({email}:{email:string}) {
  const {t}=useI18n();
  const [state,setState]=useState<"idle"|"busy"|"sent"|"failed"|"wait">("idle");
  const field="mt-2 w-full rounded-md border border-stone-300 bg-white px-3 py-2.5 font-normal focus:ring-2 focus:ring-emerald-700";
  return <form className="max-w-2xl space-y-5 pb-16 text-sm" onChange={()=>{if(state!=="busy")setState("idle");}}
    onSubmit={async event=>{
      event.preventDefault();
      if(state==="busy")return;
      const form=event.currentTarget;
      const data=new FormData(form);
      if(!String(data.get("message")).trim())return;
      setState("busy");
      try {
        const res=await fetch("/api/vendor/contact",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(Object.fromEntries(data))});
        if(res.ok)form.reset();
        setState(res.ok?"sent":res.status===429?"wait":"failed");
      }catch{setState("failed");}
    }}>
    <h2 className="text-2xl font-semibold">{t("contact.title")}</h2>
    <fieldset className="space-y-5 font-medium" disabled={state==="busy"}>
      <label className="block">{t("contact.reply")}<input className={field+" text-stone-600"} readOnly value={email}/></label>
      <label className="block">{t("contact.topic")}
        <select className={field} name="topic" required defaultValue="">
          <option value="" disabled>{t("contact.choose")}</option>
          {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}
        </select>
      </label>
      <label className="block">{t("inbox.message")}
        <textarea name="message" className={field} rows={7} required maxLength={4000}
          onInput={e=>e.currentTarget.setCustomValidity(e.currentTarget.value.trim()?"":t("inbox.write"))}/>
      </label>
      <button disabled={!email} className="inline-flex items-center gap-2 rounded-md bg-[#103f27] px-5 py-3 font-semibold text-white disabled:opacity-60">
        <Mail size={17}/>{state==="busy"?t("common.submitting"):t("contact.send")}
      </button>
    </fieldset>
    {state==="sent"&&<p role="status" className="text-emerald-800">{t("contact.sent")}</p>}
    {(state==="failed"||state==="wait")&&<p role="alert" className="text-red-800">{t(state==="failed"?"contact.failed":"contact.wait")}</p>}
  </form>;
}
