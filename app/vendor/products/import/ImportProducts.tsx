"use client";

import { useState } from "react";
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

export function ImportProducts({ vendor, onBusy }: { vendor: string; onBusy?: (value: boolean) => void }) {
  const { language, t } = useI18n();
  const tr = (a: string, b: string) => (language === "zh" ? b : a);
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
            body: JSON.stringify({ ...g.product, pending_images: images }),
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
            <button className={btn} disabled={!ready.length} onClick={() => save(false)}>
              {tr("Save drafts", "保存草稿")}
            </button>
            <button
              className="rounded-md bg-[#103f27] px-4 py-2 text-white disabled:opacity-50"
              disabled={!ready.length}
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
                    <td className="p-3">{g.product.title}</td>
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
    </fieldset>
  );
}
