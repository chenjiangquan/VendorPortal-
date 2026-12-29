"use client";

import { useRef, useState } from "react";
import { Pencil, Plus, Settings2, Trash2, X, Zap } from "lucide-react";
import { useI18n } from "@/lib/i18n";

type Settings = {
  enabled: boolean;
  message: string;
  templates: { title: string; body: string }[];
};
const defaults: Settings = {
  enabled: false,
  message: "Thanks for contacting us. We've received your enquiry and will reply here as soon as possible.",
  templates: [
    { title: "Greeting", body: "Thanks for your enquiry! How can we help?" },
    {
      title: "Delivery",
      body: "Could you share your delivery country and postcode so we can check delivery options?",
    },
    {
      title: "Wholesale",
      body: "Which products, sizes and quantities are you interested in? We can then prepare a quote.",
    },
  ],
};
const url = "/api/vendor/replies";
const button =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-line px-3 py-2 text-sm! hover:bg-panel disabled:opacity-50";
const field = "w-full rounded-lg border border-line p-2 text-sm! focus-ring";

export function Replies({ insert }: { insert?: (text: string) => boolean }) {
  const zh = useI18n().language === "zh";
  const tr = (a: string, b: string) => (zh ? a : b);
  const quick = tr("快捷回复", "Quick replies"),
    auto = tr("自动回复", "Auto-reply");
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<Settings>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [saved, setSaved] = useState(defaults);
  const [automatic, tab] = useState(false),
    [index, edit] = useState<number | null>(null);
  const [title, name] = useState(""),
    [body, write] = useState("");
  async function open() {
    tab(!insert);
    edit(null);
    fail("");
    set(undefined);
    wait(true);
    dialog.current?.showModal();
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw Error();
      const initial = (await response.json()) ?? defaults;
      set(initial);
      setSaved(initial);
    } catch {
      fail(tr("无法加载回复设置，请稍后重试。", "Could not load reply settings."));
    } finally {
      wait(false);
    }
  }
  async function save(next: Settings) {
    wait(true);
    fail("");
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw Error();
      set(next);
      setSaved(next);
      edit(null);
      if (automatic) dialog.current?.close();
    } catch {
      fail(tr("保存失败，请重试。", "Could not save changes."));
    } finally {
      wait(false);
    }
  }
  function start(i: number) {
    edit(i);
    name(data?.templates[i]?.title ?? "");
    write(data?.templates[i]?.body ?? "");
    fail("");
  }
  const settings = tr("回复设置", "Reply settings");
  return (
    <>
      <button
        type="button"
        className={button}
        title={insert ? quick : settings}
        aria-label={insert ? quick : settings}
        onClick={open}
      >
        {insert ? (
          <>
            <Zap size={15} />
            {quick}
          </>
        ) : (
          <Settings2 size={16} />
        )}
      </button>
      <dialog
        ref={dialog}
        aria-label={settings}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto max-h-[88dvh] w-[94vw] max-w-lg overflow-auto rounded-lg bg-white text-sm text-ink shadow-xl backdrop:bg-black/35"
      >
        <fieldset disabled={busy} className="min-w-0 space-y-4 p-4">
          <div className="flex items-center gap-2">
            {[quick, auto].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={automatic === !!i}
                className={button + " aria-pressed:bg-neutral-200"}
                onClick={() => {
                  tab(!!i);
                  edit(null);
                  fail("");
                }}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              aria-label={tr("关闭", "Close")}
              className="ml-auto p-2"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          {busy && <progress className="w-full" />}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {data &&
            (automatic ? (
              <div className="space-y-3">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    role="switch"
                    className="size-4 accent-emerald-800"
                    checked={data.enabled}
                    onChange={(e) => set({ ...data, enabled: e.target.checked })}
                  />
                  {tr("启用自动回复", "Enable auto-reply")}
                </label>
                <p className="text-xs text-neutral-600">
                  {tr(
                    "买家发来消息时自动回复，同一买家每 24 小时最多一次。",
                    "Reply automatically to each buyer at most once every 24 hours.",
                  )}
                </p>
                <textarea
                  aria-label={auto}
                  className={field}
                  rows={5}
                  maxLength={1000}
                  value={data.message}
                  onChange={(e) => set({ ...data, message: e.target.value })}
                />
                <button
                  type="button"
                  className={button + " bg-ink text-white hover:bg-neutral-700!"}
                  disabled={data.enabled && !data.message.trim()}
                  onClick={() => save(data)}
                >
                  {tr("保存", "Save")}
                </button>
              </div>
            ) : index !== null ? (
              <div className="space-y-3">
                <input
                  aria-label={tr("模板名称", "Template name")}
                  placeholder={tr("模板名称", "Template name")}
                  className={field}
                  maxLength={60}
                  value={title}
                  onChange={(e) => name(e.target.value)}
                />
                <textarea
                  aria-label={quick}
                  className={field}
                  rows={5}
                  maxLength={4000}
                  value={body}
                  onChange={(e) => write(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <button type="button" className={button} onClick={() => edit(null)}>
                    {tr("取消", "Cancel")}
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={!title.trim() || !body.trim()}
                    onClick={() => {
                      const templates = [...data.templates];
                      templates[index] = { title: title.trim(), body: body.trim() };
                      void save({ ...data, templates });
                    }}
                  >
                    {tr("保存", "Save")}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {data.templates.map((item, i) => (
                  <div key={i} className="flex items-center gap-1 border-b border-line pb-3">
                    <button
                      type="button"
                      className="min-w-0 flex-1 break-words text-left hover:text-emerald-800"
                      onClick={() => {
                        if (!insert) return start(i);
                        if (insert(item.body)) dialog.current?.close();
                        else
                          fail(
                            tr(
                              "插入后超过 4000 字，请先缩短草稿。",
                              "Shorten the draft to stay within 4,000 characters.",
                            ),
                          );
                      }}
                    >
                      <strong>{item.title}</strong>
                      <span className="mt-1 block whitespace-pre-wrap text-sm text-neutral-600">
                        {item.body}
                      </span>
                    </button>
                    <button type="button" className="p-2" title={tr("编辑", "Edit")} onClick={() => start(i)}>
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="p-2 text-red-700"
                      title={tr("删除", "Delete")}
                      onClick={() => {
                        if (confirm(tr("删除模板？", "Delete template?")))
                          void save({ ...data, templates: data.templates.filter((_, j) => j !== i) });
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                <button
                  className={button}
                  type="button"
                  disabled={data.templates.length >= 15}
                  onClick={() => start(data.templates.length)}
                >
                  <Plus size={16} />
                  {tr("新增模板", "Add template")}
                </button>
              </>
            ))}
        </fieldset>
      </dialog>
    </>
  );
}
