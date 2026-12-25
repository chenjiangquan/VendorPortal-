import { categoryFields } from "@/lib/category-details";
import type { DescriptionDetailRow } from "@/lib/product-description";

export function CategoryDetails({ categoryId, rows, onChange, readOnly, zh }: {
  categoryId: string; rows: DescriptionDetailRow[]; onChange: (rows: DescriptionDetailRow[]) => void;
  readOnly: boolean; zh: boolean;
}) {
  const fields = categoryFields[categoryId];
  if (!fields?.length) return null;
  const style = "focus-ring mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm shadow-sm disabled:bg-panel";
  return <details className="mt-5 border-t border-line pt-4">
    <summary className="cursor-pointer text-sm font-medium text-ink">
      {zh ? "分类专属参数（选填）" : "Category details (optional)"}
    </summary>
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      {fields.map(([label, chinese, format]) => {
        const id = "spec:" + categoryId + ":" + label;
        const unit = format && !["yesNo", "count"].includes(format) ? format : "";
        const stored = rows.find(row => row.id === id)?.value ?? "";
        const value = unit ? stored.replace(" " + unit, "") : stored;
        function update(text: string) {
          if (format === "count" && !/^\d*$/.test(text)) return;
          if (unit) {
            text = text.replace(",", ".");
            if (!/^(?:\d+\.?\d*)?$/.test(text)) return;
          }
          const next = rows.filter(row => row.id !== id);
          if (text) next.push({ id, label, value: unit ? text + " " + unit : text, locked: true });
          onChange(next);
        }
        return <label key={id} className="min-w-0 text-sm font-medium text-slate-700">
          {zh ? chinese : label}{unit && " (" + unit + ")"}
          {format === "yesNo" ? (
            <select className={style} value={value} disabled={readOnly} onChange={e => update(e.target.value)}>
              <option value="">{zh ? "请选择" : "Select"}</option>
              <option value="Yes">{zh ? "是" : "Yes"}</option>
              <option value="No">{zh ? "否" : "No"}</option>
            </select>
          ) : <input className={style} disabled={readOnly} value={value} onChange={e => update(e.target.value)}
            inputMode={unit ? "decimal" : format === "count" ? "numeric" : "text"} />}
        </label>;
      })}
    </div>
  </details>;
}
