import { Columns3 } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";

export function SheetColumns({
  options,
  visible,
  toggle,
  locked,
}: {
  options: Record<string, string>;
  visible: string[];
  toggle: (key: string) => void;
  locked?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const zh = useI18n().language === "zh";
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <details
      ref={ref}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md border border-line bg-white px-3 py-2 hover:bg-panel">
        <Columns3 size={16} />
        {zh ? "列" : "Columns"}
      </summary>
      <div className="absolute right-0 z-40 mt-1 max-h-[55dvh] w-64 max-w-[85vw] overflow-auto rounded-md border border-line bg-white p-1 shadow-lg">
        {Object.entries(options).map(([key, label]) => (
          <label key={key} className="flex cursor-pointer items-center gap-2 rounded p-2 hover:bg-panel">
            <input
              type="checkbox"
              className="accent-emerald-800"
              checked={visible.includes(key)}
              disabled={locked === key || (visible.length === 1 && visible[0] === key)}
              onChange={() => toggle(key)}
            />
            {label}
          </label>
        ))}
      </div>
    </details>
  );
}
