"use client";

import { availableCountries, enabledMarkets, currencies, workbookPricing, shippingFor, total, type Settings } from "@/lib/market-pricing";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type JSZip from "jszip";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { headers, parseProducts, productExample } from "@/lib/product-import";
import { download, readSheet } from "@/lib/workbook";
import { createClient } from "@/lib/supabase/client";

type Group = ReturnType<typeof parseProducts>[number];
const btn =
  "flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 font-medium disabled:opacity-50";

async function image(entry: JSZip.JSZipObject, compress: boolean) {
  const chunks: Uint8Array[] = [];
  await new Promise<void>((resolve, reject) => {
    let size = 0;
    const stream = (
      entry as JSZip.JSZipObject & { internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array> }
    ).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        size += chunk.length;
        if (size > (compress ? 24 : 8) * 1024 * 1024) {
          stream.pause();
          reject(Error((compress ? "24" : "8") + " MB: " + entry.name));
        } else chunks.push(chunk);
      })
      .on("error", reject)
      .on("end", resolve)
      .resume();
  });
  const ext = entry.name.split(".").pop()!.toLowerCase().replace("jpg", "jpeg");
  const blob = new Blob(chunks as BlobPart[], { type: "image/" + ext });
  const bitmap = await createImageBitmap(blob);
  try {
    if (compress && ext !== "webp" && bitmap.width * bitmap.height <= 24000000) {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (context) {
        context.drawImage(bitmap, 0, 0);
        const smaller = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/webp", 0.95),
        );
        if (smaller?.type === "image/webp" && smaller.size < blob.size && smaller.size <= 8 * 1024 * 1024)
          return { blob: smaller, ext: "webp" };
      }
    }
  } finally {
    bitmap.close();
  }
  if (blob.size > 8 * 1024 * 1024) throw Error("8 MB: " + entry.name);
  return { blob, ext };
}

export function ImportProducts({ vendor, onBusy, previewSettings }: {
  vendor: string; onBusy?: (value: boolean) => void; previewSettings?: Settings;
}) {
  const { language, t } = useI18n();
  const tr = (a: string, b: string) => (language === "zh" ? b : a);
  const [selected, select] = useState<string[]>([]);
  const previewOnly = !!previewSettings;
  const [settings, setSettings] = useState<Settings | null>(previewSettings ?? null);
  const managed = previewOnly || !!availableCountries.length;
  const countries = settings ? (previewOnly ? Object.keys(settings).filter(code => settings[code].enabled) : enabledMarkets(settings)) : [];
  const names = new Intl.DisplayNames(language, { type: "region" });
  useEffect(() => {
    if (managed && !previewOnly) fetch("/api/vendor/markets").then(async res => {
      if (!res.ok) throw Error();
      setSettings(await res.json());
    }).catch(() => { setSettings({}); toast.error("Markets unavailable"); });
  }, [managed, previewOnly]);
  function importPayload(product: Group["product"]) {
    if (!managed) return product;
    const rows = product.has_variants ? product.variants : [product];
    return { ...product, price: null, compare_at_price: null,
      variants: product.variants.map(v => ({ ...v, price: null, compare_at_price: null })),
      market_pricing: workbookPricing(selected, settings!, rows) };
  }
  const [groups, setGroups] = useState<Group[]>([]),
    [zip, setZip] = useState<JSZip>(),
    [busy, setWorking] = useState(false);
  function setBusy(value: boolean) {
    setWorking(value);
    onBusy?.(value);
  }
  const [compress, setCompress] = useState(false);
  const ready = groups.filter((g) => !g.errors.length && !g.saved);
  const errors = groups.flatMap((g) => g.errors.map((e) => [g.group, e]));
  async function preview(data: FormData) {
    setBusy(true);
    setGroups([]);
    try {
      const file = data.get("images") as File;
      if (file.size > 250 * 1024 * 1024) throw Error("ZIP > 250 MB");
      const archive = file.size ? await (await import("jszip")).default.loadAsync(file) : undefined;
      const sheet = await readSheet(data.get("sheet") as File, 1002);
      const db = createClient(),
        skus: string[] = [];
      for (const table of ["vendor_products", "product_variants"]) {
        for (let start = 0; ; start += 500) {
          const { data: items } = await db
            .from(table)
            .select("sku")
            .eq("vendor_id", vendor)
            .order("id")
            .range(start, start + 499)
            .throwOnError();
          skus.push(...items.map((x) => x.sku || ""));
          if (items.length < 500) break;
        }
      }
      const result = parseProducts(sheet, Object.keys(archive?.files || {}), skus);
      if (!result.length) throw Error(tr("Add at least one product below the example.", "请在示例行下方添加至少一个产品。"));
      setZip(archive);
      setGroups(result);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(submit: boolean) {
    if (previewOnly) return;
    setBusy(true);
    const storage = createClient().storage.from("product-images");
    try {
      for (const g of ready) {
        const images = g.urls.map((url, position) => ({ url, position, storage_path: "" }));
        let saving = false;
        try {
          for (const path of g.paths) {
            const { blob, ext } = await image(zip!.files[path], compress);
            const key = vendor + "/pending/" + crypto.randomUUID() + "." + ext;
            const { error } = await storage.upload(key, blob);
            if (error) throw error;
            images.push({
              url: storage.getPublicUrl(key).data.publicUrl,
              position: images.length,
              storage_path: key,
            });
          }
          saving = true;
          const res = await fetch("/api/vendor/import", {
            method: "POST",
            body: JSON.stringify({ ...importPayload(g.product), pending_images: images }),
          });
          if (!res.ok) {
            if (res.status === 409 || res.status === 400) saving = false;
            throw Error((await res.text()).slice(0, 100));
          }
          const { id } = await res.json();
          g.saved = t("product.filterDraft");
          if (submit) {
            const response = await fetch("/api/vendor/products/bulk-submit", {
              method: "POST",
              body: JSON.stringify({ productIds: [id] }),
            });
            const info = await response.json();
            if (!info.successCount)
              throw Error(info.failedItems?.[0]?.error || info.error || "Submission failed");
            g.saved = t("product.filterSubmitted");
          }
        } catch (e) {
          g.errors.push(String(e));
          const paths = images.map((x) => x.storage_path).filter(Boolean);
          if (!saving && paths.length) await storage.remove(paths);
        }
        setGroups([...groups]);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5 text-sm">
      {previewOnly && <p className="rounded-md bg-amber-50 p-3 text-amber-900">
        {tr("Preview only. Using saved countries and fees. Files stay in this browser; nothing is saved or published.",
          "仅供预览：使用已保存的国家和运费，文件仅在浏览器中读取，不保存或发布商品。")}
      </p>}
      {managed && <fieldset className="space-y-3">
        <legend className="font-semibold">{tr("1. Choose sales countries", "1. 勾选销售国家")}</legend>
        <p className="text-slate-600">{tr("Select one or more countries using the same currency. Delivery is added per item.",
          "可多选相同币种的国家。每件商品将分别加上各国运费。")}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {countries.map(code => {
            const shipping = settings![code].shipping;
            const checked = selected.includes(code);
            const otherCurrency = selected.length > 0 && currencies[selected[0]] !== currencies[code];
            return <label key={code} className={`flex items-start gap-3 rounded-lg border p-3 ${checked ? "border-emerald-800 bg-emerald-50" : "border-line"}`}>
              <input type="checkbox" className="mt-1 size-4 accent-emerald-900" checked={checked}
                disabled={!shipping || otherCurrency} onChange={() => {
                  select(checked ? selected.filter(c => c !== code) : [...selected, code]);
                  setGroups([]);
                  setZip(undefined);
                }} />
              <span className="font-medium">{names.of(code)} · {currencies[code]}
                <span className="block text-xs font-normal text-slate-600">
                  {!shipping ? tr("Set delivery first", "请先设置运费") : otherCurrency ? tr("Different currency", "币种不同") :
                    settings![code].tiers?.length ? tr("Tiered delivery","分档运费") : tr("Delivery per item: ", "单件运费：") + shipping}
                </span>
              </span>
            </label>;
          })}
        </div>
        {!settings ? tr("Loading…", "加载中…") : !previewOnly &&
          <a className="text-emerald-900 underline" href="/vendor/markets">{tr("Manage countries and delivery", "管理销售国家和运费")}</a>}
      </fieldset>}
      {managed && (
        <details className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 leading-relaxed">
          <summary className="cursor-pointer font-semibold text-emerald-900">
            {tr("Sales country and pricing guide", "销售国家与价格填写教程")}
          </summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>{tr(
              "In Countries & shipping, enable the country and set flat or tiered delivery per item. Enter 0 for free delivery.",
              "在「国家和运费」开启国家，点击「设置」填写固定或分档运费并保存。包邮填 0。",
            )}</li>
            <li>{tr(
              "Choose countries above, not in Excel. All selected countries share the item price. For different prices or currencies, save a draft and edit its quotes instead of importing twice.",
              "在上方勾选国家，不用在 Excel 新增国家列。整份表共用商品售价。不同售价或币种请先保存草稿，再编辑分国报价，不要重复导入。",
            )}</li>
            <li>{tr(
              "Use the currency shown above. For each variant, enter numbers only: Price excludes delivery. Compare at is optional and must exceed Price if entered.",
              "按所选币种为每个规格填写纯数字。Price 填不含运费的商品售价；Compare at 为选填的折扣前商品价，填写时须高于 Price。",
            )}</li>
          </ol>
          <p className="mt-3 font-medium">{tr(
            "Example: US · USD, delivery 50. Enter 500 in Price, not 550. The delivered price is USD 550.",
            "示例：选择美国（US · USD），单件运费为 50。Price 填 500，系统自动算出含运费售价 550 美元，不要填 550。",
          )}</p>
        </details>
      )}
      {(!managed || selected.length > 0) && <>
      {managed && <h3 className="font-semibold">{tr("2. Upload products", "2. 上传商品")} · {currencies[selected[0]]}</h3>}
      <button className={btn} onClick={() => download("DSH-products", [headers], productExample)}>
        <Download size={16} />
        {tr("Excel template", "下载 Excel 模板")}
      </button>
      <p className="text-sm text-slate-600">
        {tr(
          "Row 2 is an example. Leave it unchanged and start on row 3, or delete it. The unchanged example is skipped.",
          "第 2 行是示例，保留原样会自动跳过。请从第 3 行开始填写，也可以先删除示例行。",
        )}
      </p>
      <details className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 leading-relaxed">
        <summary className="cursor-pointer font-semibold text-emerald-900">
          {tr("Image guide: ZIP folders or image links", "图片导入教程：ZIP 文件夹或图片链接")}
        </summary>
        <p className="mt-3">
          {tr(
            "A001 is a Group ID, not the product name. These three sizes share one set of images.",
            "A001 是自定义分组编号，不是产品名称。下表中同款沙发的三个尺寸共用一组图片，只需上传一次。",
          )}
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full whitespace-nowrap bg-white text-left text-xs [&_td]:p-2 [&_th]:p-2">
            <thead>
              <tr>
                <th>Group ID</th>
                <th>Title</th>
                <th>SKU</th>
                <th>Size</th>
              </tr>
            </thead>
            <tbody>
              {[180, 200, 220].map((size) => (
                <tr key={size} className="border-t border-line">
                  <td>A001</td>
                  <td>Linen Sofa</td>
                  <td>SOFA-{size}</td>
                  <td>{size}cm</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 grid gap-5 sm:grid-cols-2">
          <div>
            <strong>{tr("Option 1 · ZIP", "方式一 · ZIP 压缩包")}</strong>
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                {tr(
                  "Repeat Group ID and Title for each size, with a different SKU. Use A002 for another product.",
                  "同款每个尺寸一行，Group ID 和 Title 相同，SKU 不同。另一款产品换用 A002。",
                )}
              </li>
              <li>
                {tr(
                  "Name each folder exactly like its Group ID. Put the cover image first.",
                  "用完全一致的编号命名文件夹，首图命名为 01.jpg，其余按顺序编号。",
                )}
              </li>
              <li>
                {tr(
                  "Zip the folders together and select the ZIP alongside the workbook.",
                  "将各文件夹一起压缩成一个 ZIP，与 Excel 一起选择，再点预览。",
                )}
              </li>
            </ol>
            <pre className="mt-2 rounded bg-white p-2 text-xs">
              {
                "Images.zip\n├─ A001\n│  ├─ 01.jpg\n│  ├─ 02.jpg\n│  └─ 03.jpg\n└─ A002\n   ├─ 01.jpg\n   └─ 02.jpg"
              }
            </pre>
          </div>
          <div>
            <strong>{tr("Option 2 · URLs", "方式二 · 图片直链")}</strong>
            <p>
              {tr(
                "Paste public HTTPS image links into Image 1 to Image 12. Image 1 is the cover. Do not embed pictures or paste sharing pages.",
                "在 Image 1 至 Image 12 填写无需登录的 HTTPS 图片直链，Image 1 是首图。不要直接粘贴图片或网盘分享页。",
              )}
            </p>
            <p className="mt-2">
              {tr(
                "For shared photos, enter links only on the first row of the group. Leave the other variants’ image cells blank. Use either links or ZIP per product and preview the image count.",
                "共用图片时，只在同组第一行填写图片链接，其他规格的图片列留空。每款产品选直链或 ZIP 其中一种，保存前预览图片数量。",
              )}
            </p>
            <p className="mt-2 text-xs text-slate-600">
              {tr(
                "At least 1 image per product · JPG, PNG, WebP · 8 MB per uploaded file · 250 MB per ZIP",
                "每个产品至少 1 张 · JPG、PNG、WebP · 上传时每张不超过 8 MB · ZIP 不超过 250 MB",
              )}
            </p>
          </div>
        </div>
      </details>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void preview(new FormData(e.currentTarget));
        }}
        onChange={() => setGroups([])}
        className="grid gap-3 sm:grid-cols-2"
      >
        <label className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-white p-4 font-semibold focus-within:border-emerald-700">
          {tr("Product Excel (.xlsx) · Required", "产品 Excel (.xlsx) · 必填")}
          <span className="mb-1 text-xs font-normal leading-5 text-slate-600">
            {tr(
              "A001 is an example Group ID you choose, not the product name. Enter the name in Title. Use the same Group ID and a unique SKU for each variant.",
              "A001 是自定义的产品分组编号（Group ID）示例，不是产品名称。名称填在 Title 列。同款各规格使用相同编号、不同 SKU。",
            )}
          </span>
          <input
            className="mt-auto w-full font-normal file:mr-2 file:cursor-pointer file:rounded file:bg-slate-100 file:px-3 file:py-2"
            name="sheet"
            type="file"
            required
            accept=".xlsx"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-white p-4 font-semibold focus-within:border-emerald-700">
          {tr("Image ZIP · Optional with image links", "图片 ZIP · 已填图片直链可不传")}
          <span className="mb-1 text-xs font-normal leading-5 text-slate-600">
            {tr(
              "Use one folder per Group ID. Add A001/01.jpg, A001/02.jpg, etc. just once. All colours and sizes in A001 share these photos.",
              "每个 Group ID 建一个文件夹。图片只放一次，如 A001/01.jpg、A001/02.jpg。A001 下所有颜色和尺寸自动共用这组图片。",
            )}
          </span>
          <input
            className="mt-auto w-full font-normal file:mr-2 file:cursor-pointer file:rounded file:bg-slate-100 file:px-3 file:py-2"
            name="images"
            type="file"
            accept=".zip"
          />
        </label>
        <button className={`${btn} justify-self-end sm:col-span-2`} type="submit">
          {tr("Preview", "预览")}
        </button>
      </form>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={compress}
          onChange={(e) => setCompress(e.target.checked)}
          className="accent-[#103f27]"
        />
        {tr(
          "Compress ZIP photos · WebP 95% (lossy, original dimensions)",
          "压缩 ZIP 内图片 · WebP 质量 95（有损，保留原尺寸）",
        )}
      </label>
      {busy && <progress className="w-full" />}
      {!!groups.length && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <strong className="mr-auto">
              {tr("Ready", "可导入")} {ready.length} / {groups.length} · {tr("Saved", "已保存")}{" "}
              {groups.filter((g) => g.saved).length}
            </strong>
            {!!errors.length && (
              <button
                className={btn}
                onClick={() => download("DSH-errors", [["Group ID", "Row / Error"], ...errors])}
              >
                {tr("Error report", "下载错误报告")}
              </button>
            )}
            <button className={btn} disabled={previewOnly || !ready.length} onClick={() => save(false)}>
              {tr("Save drafts", "保存草稿")}
            </button>
            <button
              className="rounded-md bg-[#103f27] px-4 py-2 text-white disabled:opacity-50"
              disabled={previewOnly || !ready.length}
              onClick={() => save(true)}
            >
              {tr("Submit for review", "提交审核")}
            </button>
          </div>
          <div className="overflow-auto rounded-lg border border-line bg-white">
            <table className="w-full text-left">
              <thead>
                <tr>
                  {["Group ID", t("nav.products"), "SKUs", tr("Images", "图片"), t("product.status")].map(
                    (h) => (
                      <th className="p-3" key={h}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr className="border-t border-line" key={g.group}>
                    <td className="p-3">{g.group}</td>
                    <td className="p-3">{g.product.title}
                      {managed && !g.errors.length && selected.map(code => {
                        const rows = g.product.has_variants ? g.product.variants : [g.product];
                        const values = rows.map(row => Number(total(String(row.price), shippingFor(settings![code],String(row.price)))));
                        const min = Math.min(...values), max = Math.max(...values);
                        return <div key={code} className="text-xs text-emerald-900">
                          {code} · {tr("Delivered", "含运费")} {currencies[code]} {min.toFixed(2)}{max > min && " – " + max.toFixed(2)}
                        </div>;
                      })}</td>
                    <td className="p-3">{g.count}</td>
                    <td className="p-3">{g.paths.length + g.urls.length}</td>
                    <td className="p-3">
                      {g.saved || (!g.errors.length && tr("Ready", "可导入"))}
                      <span className="text-red-700">{g.errors.join("; ")}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>}
    </fieldset>
  );
}
