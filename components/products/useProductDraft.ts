"use client";

import { useEffect, useRef, useState } from "react";

export function useProductDraft(snapshot: string, initialRevision: string | undefined, create: boolean,
  busy: boolean, temporary: boolean) {
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const destination = useRef("");
  const revision = useRef(initialRevision ?? null);
  const [saved, setSaved] = useState(snapshot);
  const [state, setState] = useState(initialRevision ? "restored" : "");
  const pending = useRef(Promise.resolve());
  const done = useRef(false);
  const dirty = snapshot !== saved;

  function write(value: string | null) {
    const task = pending.current.then(async () => {
      if (done.current || (!value && !revision.current)) return;
      setState("saving");
      const res = await fetch("/api/vendor/products/autosave", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: revision.current, snapshot: value ? JSON.parse(value) : null })
      });
      if (!res.ok) throw Error(res.status === 409 ? "conflict" : "failed");
      revision.current = value ? (await res.json()).revision : null;
      if (value) setSaved(value);
      setState("saved");
    });
    pending.current = task.catch(error => setState(error.message === "conflict" ? "conflict" : "failed"));
    return task;
  }

  useEffect(() => {
    if (!create || !dirty || busy || done.current) return;
    const timer = setTimeout(() => { void write(snapshot); }, 1500);
    return () => clearTimeout(timer);
  }, [snapshot, dirty, busy, create]);

  const pendingChanges = dirty || busy || temporary || ["saving", "failed", "conflict"].includes(state);
  const guard = pendingChanges || (create && (state === "saved" || state === "restored"));
  useEffect(() => {
    if (!guard) return;
    function unload(event: BeforeUnloadEvent) {
      if (done.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function navigate(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || done.current || link.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey ||
          link.origin !== location.origin || link.hasAttribute("download")) return;
      event.preventDefault();
      event.stopPropagation();
      destination.current = link.href;
      leaveDialog.current?.showModal();
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
    };
  }, [guard]);

  return {
    leaveDialog, pendingChanges,
    leave() {
      done.current = true;
      location.assign(destination.current);
    },
    state: dirty && !["saving","failed","conflict"].includes(state) ? "dirty" : state,
    async flush() {
      await pending.current;
      if (dirty || !revision.current) await write(snapshot);
      return revision.current;
    },
    discard: () => write(null),
    saveImages: (images: unknown[]) => write(JSON.stringify({ ...JSON.parse(snapshot), product_images: images })),
    finish: () => { done.current = true; }
  };
}
