import { useRef } from "react";
import { ChevronDown } from "lucide-react";
import { dimensionParts, sizeImageText, type DescriptionDetailRow } from "@/lib/product-description";
import { useI18n } from "@/lib/i18n";

const careOptions = [
  ["Wipe with a soft dry cloth", "用柔软干布擦拭"],
  ["Wipe with a damp cloth", "用湿布擦拭"],
  ["Vacuum regularly", "定期吸尘"],
  ["Spot clean only", "仅局部清洁"],
  ["Avoid direct sunlight", "避免阳光直射"],
  ["Avoid harsh chemicals", "避免使用强效化学清洁剂"],
  ["Professional cleaning only", "仅限专业清洁"],
];

export function FurnitureField({ row, readOnly, onChange }: {
  row: DescriptionDetailRow; readOnly?: boolean; onChange: (value: string) => void;
}) {
  const { language } = useI18n();
  const zh = language === "zh";
  const previous = useRef("");
  const { value } = row;
  const field = "mt-1 w-full rounded-md border border-line px-3 py-2 text-sm shadow-sm focus-ring disabled:bg-panel";
  const measurement = (label: string, number: string, update: (text: string) => void) => (
    <label key={label} className="block text-xs text-slate-600">
      {label}
      <input className={field} inputMode="decimal" value={number} disabled={readOnly}
        onChange={event => {
          const text = event.target.value.replace(",", ".");
          if (/^\d*\.?\d*$/.test(text)) update(text);
        }} />
    </label>
  );

  if (row.id === "dimensions") {
    const image = value === sizeImageText;
    const parts = dimensionParts(value);
    const labels = zh ? ["宽", "深", "高"] : ["Width", "Depth", "Height"];
    return <div className="mt-2 space-y-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={image} disabled={readOnly} className="accent-[#103f27]"
          onChange={event => {
            if (event.target.checked) previous.current = value;
            onChange(event.target.checked ? sizeImageText : previous.current);
          }} />
        {zh ? "详情请看尺寸图" : "See dimensions image"}
      </label>
      {!image && (value && !parts
        ? <input className={field} aria-label={row.label} value={value} disabled={readOnly} onChange={e => onChange(e.target.value)} />
        : <div className="grid gap-2 sm:grid-cols-3">
          {labels.map((label, i) => measurement(label + " (cm)", parts?.[i] ?? "", text => {
            const next = parts?.slice() ?? ["", "", ""];
            next[i] = text;
            onChange(next.some(Boolean) ? `W${next[0]} × D${next[1]} × H${next[2]} cm` : "");
          }))}
        </div>)}
    </div>;
  }

  if (row.id === "product-weight") {
    if (value && !/^[\d.]+ kg$/.test(value))
      return <input className={field} aria-label={row.label} value={value} disabled={readOnly} onChange={e => onChange(e.target.value)} />;
    return measurement(zh ? "净重 (kg)" : "Net weight (kg)", value.replace(/ kg$/, ""), text => onChange(text ? text + " kg" : ""));
  }

  const selected = value ? value.split("; ") : [];
  const options = [...careOptions];
  for (const item of selected) {
    if (!options.some(([key]) => key === item)) options.push([item, item]);
  }
  const display = selected.map(item => options.find(([key]) => key === item)?.[zh ? 1 : 0]).join(zh ? "；" : "; ");
  return <details className="group mt-1 rounded-md border border-line text-sm shadow-sm">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 break-words px-3 py-2">
      <span className="min-w-0">{display || (zh ? "选择保养方式（可多选）" : "Select care instructions")}</span>
      <ChevronDown size={16} className="shrink-0 group-open:rotate-180" />
    </summary>
    <div className="border-t border-line p-1">
      {options.map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 hover:bg-panel">
        <input type="checkbox" className="accent-[#103f27]" disabled={readOnly} checked={selected.includes(key)}
          onChange={event => onChange((event.target.checked ? [...selected, key] : selected.filter(item => item !== key)).join("; "))} />
        {zh ? label : key}
      </label>)}
    </div>
  </details>;
}
