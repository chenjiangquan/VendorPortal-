"use client";

import { MarketPricing } from "./MarketPricing";
import { currencies, enabledMarkets, priceKey, pricingIssue, total, type Pricing, type Settings } from "@/lib/market-pricing";
import { useProductDraft } from "./useProductDraft";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { HelpCircle, ImageIcon, Plus, Save, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ProductImageDraft, ProductImageUploader } from "@/components/products/ProductImageUploader";
import { ProductOption, VariantEditor, VariantRow } from "@/components/products/VariantEditor";
import { CategorySelector } from "@/components/products/CategorySelector";
import { CategoryDetails } from "./CategoryDetails";
import { activeDetails } from "@/lib/category-details";
import { categorySelection, flattenCategories, inferCategory } from "@/lib/shopify-categories";
import { AiProductCopyButton } from "@/components/products/AiProductCopyButton";
import { translateClientError } from "@/lib/client-errors";
import { FurnitureField } from "./FurnitureFields";
import { DescriptionData, editorDetails, furnitureIssue, normaliseDescriptionData, normaliseOverviewLines, titleCaseRequiredDescriptionDetails, titleCaseText } from "@/lib/product-description";
import { inferProductType } from "@/lib/product-type";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";

export function ProductForm({ product, mode = "create", readOnly = false, vendorId, revision, markets = null }: { markets?: Settings | null; revision?: string; product?: any; mode?: "create" | "edit" | "change-request"; readOnly?: boolean; vendorId?: string }) {
  const router = useRouter();
  const { t, language } = useI18n();
  const zh = language === "zh";
  const [uploading, setUploading] = useState(false);
  const [sku, setSku] = useState<string>(product?.sku ?? "");
  const [checked, setChecked] = useState(false);
  const lock = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const createdId = useRef<string | null>(null);
  const initialDescription = useMemo(() => normaliseDescriptionData(product?.description_data), [product?.description_data]);
  const initialImages = useMemo<ProductImageDraft[]>(() => [...(product?.product_images ?? [])].sort((a,b) => a.position - b.position), [product?.product_images]);
  const [title, setTitle] = useState(product?.title ?? "");
  const [overviewText, setOverviewText] = useState<string>(product?.overview ?? initialDescription.overview.join("\n"));
  const initialRows: DescriptionData["details"] = product?.details ?? initialDescription.details;
  const [details, setDetails] = useState(() => editorDetails(initialRows.filter(row => !row.id.startsWith("spec:"))));
  const [specs, setSpecs] = useState(() => initialRows.filter(row => row.id.startsWith("spec:")));
  const [manual, setSelection] = useState(() => {
    if (!product?.category && !product?.category_id) return null;
    const match = flattenCategories().find(item => item.id === product.category_id || item.fullName === product.category);
    return { category: product.category ?? match?.fullName ?? "", category_id: product.category_id || match?.id || "",
      shopify_category_id: product.shopify_category_id ?? "" };
  });
  const inferred = useMemo(() => manual || readOnly ? undefined : inferCategory(title), [manual, readOnly, title]);
  const selection = manual ?? (inferred ? categorySelection(inferred) : { category: "", category_id: "", shopify_category_id: "" });
  const { category } = selection;
  const currentDetails = [...details, ...activeDetails(specs, selection.category_id)];
  const [imageCount, setImageCount] = useState(initialImages.length);
  const [productImages, setProductImages] = useState<ProductImageDraft[]>(initialImages);
  const [hasVariants, setHasVariants] = useState(Boolean(product?.has_variants));
  const [mainPrice, setMainPrice] = useState(markets ? "" : String(product?.price ?? ""));
  const [mainCompareAtPrice, setMainCompareAtPrice] = useState(markets ? "" : String(product?.compare_at_price ?? ""));
  const [mainStock, setMainStock] = useState(String(product?.stock ?? 0));
  const [options, setOptions] = useState<ProductOption[]>(Array.isArray(product?.options) && product.options.length ? product.options : [{ name: "Size", values: [] }]);
  const [variants, setVariants] = useState<VariantRow[]>(() => (product?.product_variants ?? []).map((v: VariantRow) =>
    markets ? { ...v, price: null, compare_at_price: null } : v));
  const countries = enabledMarkets(markets ?? {});
  const [quotes, setQuotes] = useState<Pricing>(() => product?.market_pricing ??
    Object.fromEntries(countries.map(code => [code, { currency: currencies[code], items: {} }])));
  const marketRows = hasVariants ? variants : [{}];
  const activeKeys = new Set(marketRows.map(priceKey));
  const pricing: Pricing = {};
  for (const code of countries) {
    const quote = quotes[code];
    if (quote) pricing[code] = { ...quote, items: Object.fromEntries(Object.entries(quote.items).filter(([key]) => activeKeys.has(key))) };
  }
  const endpoint = mode === "create" ? "/api/vendor/products" : `/api/vendor/products/${product.id}`;
  const isChangeRequest = mode === "change-request";
  const productType = useMemo(() => inferProductType(title, category), [title, category]);

  const temporary = productImages.some(image => image.is_temporary);
  const fields = {
    ...(markets && { market_pricing: pricing }),
    title, overview: overviewText, details: [...details, ...specs], ...selection, sku, price: mainPrice,
    compare_at_price: mainCompareAtPrice, stock: mainStock, has_variants: hasVariants,
    options, product_variants: variants
  };
  const initialFields = useRef(JSON.stringify(fields));
  const imagesChanged = isChangeRequest && JSON.stringify(initialImages) !== JSON.stringify(productImages);
  const imagesOnly = imagesChanged && initialFields.current === JSON.stringify(fields);
  const snapshot = JSON.stringify({ ...fields, product_images: productImages.filter(image => !image.is_temporary) });
  const draft = useProductDraft(snapshot, revision, mode === "create", saving || uploading, temporary);
  const status: Record<string, string> = zh
    ? { dirty:"尚未保存", saving:"自动保存中…", restored:"已恢复云端草稿", saved:"草稿已自动保存", failed:"自动保存失败，请重试", conflict:"草稿已更改，请刷新页面" }
    : { dirty:"Unsaved changes", saving:"Saving…", restored:"Draft restored", saved:"Draft autosaved", failed:"Autosave failed. Please retry.", conflict:"Draft changed. Reload the page." };

  function buildPayload(formData: FormData, imagesForPayload = productImages, includeImageSnapshot = isChangeRequest, normaliseForSubmit = false) {
    const rawDescriptionData: DescriptionData = {
      overview: normaliseOverviewLines(overviewText),
      details: currentDetails
    };
    const descriptionData = normaliseForSubmit ? titleCaseRequiredDescriptionDetails(rawDescriptionData) : rawDescriptionData;
    const normalisedTitle = normaliseForSubmit ? titleCaseText(title) : title;
    const compareAtPrice = optionalNumber(mainCompareAtPrice);
    const mainProductPrice = markets || hasVariants ? null : requiredNumber(mainPrice);
    const mainProductStock = hasVariants ? null : requiredNumber(mainStock);
    const pendingImages = imagesForPayload.flatMap((image, index) => image.action === "add" ? [{
      url: image.url,
      storage_path: image.storage_path ?? "",
      alt_text: image.alt_text ?? "",
      position: index
    }] : []);
    const payload: Record<string, unknown> = {
      ...Object.fromEntries(formData.entries()),
      ...(markets && { market_pricing: pricing }),
      title: normalisedTitle,
      product_type: productType || null,
      price: mainProductPrice,
      compare_at_price: hasVariants ? null : compareAtPrice,
      stock: mainProductStock,
      tags: String(formData.get("tags") ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
      description_data: descriptionData,
      description: descriptionData.overview.join("\n"),
      has_variants: hasVariants,
      options: hasVariants ? options : [],
      variants: hasVariants ? variants : [],
      pending_images: pendingImages
    };

    if (includeImageSnapshot) {
      payload.product_images = imagesForPayload.map((image, index) => ({
        id: image.id,
        url: image.url,
        storage_path: image.storage_path ?? "",
        alt_text: image.alt_text ?? "",
        position: index,
        action: image.action ?? "keep"
      }));
    }

    return {
      descriptionData,
      payload
    };
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || lock.current || uploading || createdId.current) return;
    lock.current = true;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const formData = new FormData(event.currentTarget);
    setSaving(true);
    try {
      const submit = submitter?.getAttribute("value") === "submit";
      if (title.trim().length < 3 && !submit) { toast.error(translateClientError(issues[0], t)); return; }
      if (imagesChanged && !imageCount) { toast.error(t("error.productImageRequired")); return; }
      if (markets && imagesChanged && !imagesOnly) {
        toast.error(zh ? "分国定价商品请单独提交图片修改，先还原其他字段。" : "For country pricing, revert other edits and submit images separately.");
        return;
      }
      if (!imagesOnly && (submit || isChangeRequest)) {
        setChecked(true);
        if (issues.length) {
          toast.error(translateClientError(issues[0], t));
          return;
        }
      }
      await save(formData, submit);
    } finally {
      if (!createdId.current) { lock.current = false; setSaving(false); }
    }
  }

  async function save(formData: FormData, submit: boolean) {
    const compareAtPriceError = validateCompareAtPrice(hasVariants, mainPrice, mainCompareAtPrice, variants);
    if (!imagesOnly && compareAtPriceError) {
      toast.error(translateClientError(compareAtPriceError, t));
      return;
    }

    let version;
    if (mode === "create") {
      try { version = await draft.flush(); }
      catch { toast.error(zh ? "请检查草稿保存状态" : "Check the draft save status."); return; }
    }
    let imagesForPayload = productImages;
    let uploadedTemporaryPaths: string[] = [];
    try {
      const materialized = await materializeTemporaryImages(productImages, vendorId ?? product?.vendor_id ?? "", product?.id);
      imagesForPayload = materialized.images;
      uploadedTemporaryPaths = materialized.uploadedStoragePaths;
      if (imagesForPayload !== productImages) {
        setProductImages(imagesForPayload);
        setImageCount(imagesForPayload.length);
      }
    } catch (error) {
      toast.error(translateClientError(error instanceof Error ? error.message : "Could not save AI generated images.", t));
      return;
    }

    const { payload } = buildPayload(formData, imagesForPayload, isChangeRequest, submit || isChangeRequest);
    if (version) payload.revision = version;
    if (isChangeRequest) {
      const { response: res, json } = await requestApiJson("/api/vendor/product-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: product.id,
          request_type: "edit",
          reason: null,
          original_image_ids: initialImages.map(image => image.id),
          proposed_data: imagesOnly ? { imagesOnly: true, product_images: payload.product_images } : payload
        })
      }, "Update request could not be submitted. Please check your connection and try again.");
      if (!res?.ok) {
        console.error(json.details ?? json.error);
        await cleanupUploadedTemporaryImages(uploadedTemporaryPaths);
        setProductImages(productImages);
        setImageCount(productImages.length);
        toast.error(json.error ?? t("product.updateFailed"));
        return;
      }
      toast.success(t("product.updateSent"));
      draft.finish();
      router.push(`/vendor/products/${product.id}`);
      router.refresh();
      return;
    }


    if (submit && mode !== "create") {
      const { response: submitRes, json: submitJson } = await requestApiJson(`/api/vendor/products/${product.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }, "Could not submit product. Please check your connection and try again.");
      if (!submitRes?.ok) {
        console.error(submitJson.details ?? submitJson.error);
        await cleanupUploadedTemporaryImages(uploadedTemporaryPaths);
        setProductImages(productImages);
        setImageCount(productImages.length);
        toast.error(formatApiError(submitJson, "Could not submit product.", t));
        return;
      }
      toast.success(t("product.sent"));
      draft.finish();
      router.push(`/vendor/products/${product.id}`);
      router.refresh();
      return;
    }

    const { response: res, json } = await requestApiJson(endpoint, { method: mode === "create" ? "POST" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }, "Could not save product. Please check your connection and try again.");
    if (!res?.ok) {
      console.error(json.details ?? json.error);
      await cleanupUploadedTemporaryImages(uploadedTemporaryPaths);
      setProductImages(productImages);
      setImageCount(productImages.length);
      toast.error(translateClientError(json.error ?? "Could not save product.", t));
      return;
    }
    const id = json.product?.id ?? product?.id;
    if (!id) { toast.error(status.failed); return; }
    draft.finish();
    if (mode === "create") createdId.current = id;
    if (submit) {
      const { response: submitRes, json: submitJson } = await requestApiJson(`/api/vendor/products/${id}/submit`, { method: "POST" }, "Could not submit product. Please check your connection and try again.");
      if (!submitRes?.ok) {
        console.error(submitJson.details ?? submitJson.error);
        toast.error(formatApiError(submitJson, "Could not submit product.", t));
        router.replace(`/vendor/products/${id}`);
        return;
      }
      toast.success(t("product.sent"));
    } else {
      toast.success(t("product.saved"));
    }
    router.push(`/vendor/products/${id}`);
    router.refresh();
  }

  async function deleteProduct() {
    const confirmed = window.confirm(product?.status === "draft" ? t("product.permanentDelete").replace("{count}", "1") : product?.id ? t("product.confirmDelete") : t("product.confirmDiscard"));
    if (!confirmed) return;

    if (!product?.id) {
      setSaving(true);
      try { await draft.discard(); } catch { setSaving(false); toast.error(status.failed); return; }
      draft.finish();
      await cleanupUploadedTemporaryImages(productImages.flatMap((image) => image.storage_path && !image.is_temporary ? [image.storage_path] : []));
      toast.success(t("product.discarded"));
      router.push("/vendor/products");
      return;
    }

    const { response: res, json } = await requestApiJson("/api/vendor/products/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(product.status === "draft" ? { productIds: [], draftIds: [product.id] } : { productIds: [product.id] })
    }, "Product could not be deleted. Please check your connection and try again.");
    if (!res?.ok || json.failedCount) {
      toast.error(json.error ?? t("product.deleteFailed"));
      return;
    }

    draft.finish();
    toast.success(json.requestCount ? t("product.deleteRequestSubmitted") : t("product.deleted"));
    if (json.cleanupFailed) toast.warning(t("product.cleanupFailed"));
    router.push("/vendor/products");
    router.refresh();
  }

  const issues = validateForSubmit(title, { overview: normaliseOverviewLines(overviewText), details }, imageCount, hasVariants, variants, mainPrice, mainStock, !!markets);
  const quoteError = markets && pricingIssue(pricing, countries, marketRows, true, zh);
  if (quoteError) issues.unshift(quoteError);
  const compareIssue = validateCompareAtPrice(hasVariants, mainPrice, mainCompareAtPrice, variants);
  const furnitureError = furnitureIssue(details, zh);
  if (furnitureError) issues.push(furnitureError);
  const assembly = details.find(row => row.id === "assembly")?.value.trim();
  if (assembly && !assemblyChoice(assembly)) issues.push(zh ? "请重新选择安装方式。" : "Select an assembly option.");
  if (compareIssue) issues.push(compareIssue);
  if (hasVariants && options.some(option => option.values.length && !option.name.trim())) issues.push(zh ? "请填写规格名称" : "Enter an option name.");
  const cover = productImages[0];
  const prices = (hasVariants ? variants.map(row => Number(row.price)) : [Number(mainPrice)]).filter(p => p > 0);
  const firstMarket = Object.values(pricing)[0];
  const previewPrices = firstMarket && Object.values(firstMarket.items).filter(item => item.price && item.shipping)
    .map(item => Number(total(item.price, item.shipping)));
  const range = markets ? (previewPrices?.length ? firstMarket.currency + " " + Math.min(...previewPrices).toFixed(2) : "—") : prices.length ? [...new Set([Math.min(...prices), Math.max(...prices)])].map(p => "$" + p.toFixed(2)).join(" – ") : "—";
  const basePrice = Number(product?.price ?? 0);
  const baseStock = Number(product?.stock ?? 0);

  return (
    <form ref={formRef} onSubmit={handleSubmit} aria-busy={saving}>
      <dialog ref={draft.leaveDialog} aria-labelledby="leave-title" className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg p-6 shadow-xl backdrop:bg-black/40">
        <h2 id="leave-title" className="text-lg font-semibold">{zh ? "确定离开当前页面？" : "Leave this page?"}</h2>
        <p className="my-4 text-sm text-stone-600">{draft.pendingChanges
          ? (zh ? "更改尚未保存或上传未完成，离开可能丢失内容。" : "Changes or uploads are pending. You may lose them if you leave.")
          : (zh ? "产品尚未提交，已自动保存。可在「草稿」中继续编辑。" : "Your product hasn’t been submitted. You can resume it in Drafts.")}</p>
        <div className="flex justify-end gap-2 text-sm font-semibold">
          <button type="button" onClick={() => draft.leaveDialog.current?.close()} className="rounded-md border border-line px-3 py-2">{zh ? "继续编辑" : "Keep editing"}</button>
          <button type="button" onClick={draft.leave} className="rounded-md bg-[#103f27] px-3 py-2 text-white">{zh ? "离开页面" : "Leave page"}</button>
        </div>
      </dialog>
      <fieldset disabled={saving} className="min-w-0 space-y-5">
      {!readOnly && (
        <div className="sticky top-0 z-10 mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-panel py-3 md:top-16">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl font-semibold">{mode === "create" ? t("product.addProduct") : t("product.basicInfo")}</h2>
            <span role="status" className={["conflict","failed"].includes(draft.state) ? "text-sm text-red-700" : "text-xs text-stone-600"}>
              {saving ? "…" : temporary ? (zh ? "AI 图片需手动保存" : "Save to keep AI images") : status[draft.state]}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {!isChangeRequest && <>
              <button type="button" disabled={uploading} title={t("product.deleteProduct")} onClick={deleteProduct} className="rounded-md p-2 text-stone-500 hover:bg-red-50 hover:text-red-700"><Trash2 size={17}/></button>
              <button type="submit" formNoValidate disabled={uploading} className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2.5 disabled:opacity-50"><Save size={16}/>{t("product.saveDraft")}</button>
            </>}
            <button type="submit" formNoValidate value="submit" disabled={uploading} className="inline-flex items-center gap-2 rounded-md bg-[#103f27] px-4 py-2.5 text-white disabled:opacity-50"><Send size={16}/>{t(isChangeRequest ? "product.submitUpdateRequest" : "product.submitToAdmin")}</button>
          </div>
        </div>
      )}
      {checked && issues.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <strong>{zh ? "提交前请补全" : "Before submitting"} ({issues.length})</strong>
          <ul className="mt-1 list-inside list-disc">{issues.map(issue => <li key={issue}>{translateClientError(issue,t)}</li>)}</ul>
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(350px,1fr)]">
        <div className="min-w-0 space-y-5">
      <Section title={t("product.images") + "  " + imageCount}>
        <ProductImageUploader
          productId={isChangeRequest ? undefined : product?.id}
          vendorId={product?.vendor_id ?? vendorId ?? ""}
          existing={productImages}
          readOnly={readOnly}
          staging={isChangeRequest}
          onUploading={setUploading}
          persistRemoval={mode === "create" ? draft.saveImages : undefined}
          onChange={setImageCount}
          onImagesChange={setProductImages}
        />
        {isChangeRequest && <p className="md:col-span-2 text-sm text-slate-500">{t("image.review")}</p>}
      </Section>

      <Section title={t("product.basicInfo")}>
        <div className="md:col-span-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
            <LabelText label={t("product.title")} required />
            <AiProductCopyButton
              images={productImages}
              title={title}
              overviewText={overviewText}
              details={currentDetails}
              target="title"
              formRef={formRef}
              readOnly={readOnly}
              onApply={(result) => {
                if (result.title) setTitle(result.title);
                if (result.overviewText) setOverviewText(result.overviewText);
              }}
            />
          </div>
          <input
            name="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            disabled={readOnly}
            className="focus-ring w-full rounded-md border border-line bg-white px-4 py-2 text-sm shadow-sm disabled:bg-panel"
          />
        </div>
        <CategorySelector
          selected={selection}
          disabled={readOnly}
          className=""
          onChange={setSelection}
        />
        <ProductTypeAutoField value={productType} />
      </Section>

      <Section title={t("product.variants")}>
        <VariantEditor
          enabled={hasVariants}
          options={options}
          variants={variants}
          hidePrices={!!markets}
          basePrice={markets ? 0 : Number(mainPrice || basePrice || 0)}
          baseSku={sku}
          baseStock={Number(mainStock || baseStock || 0)}
          readOnly={readOnly}
          onEnabledChange={setHasVariants}
          onOptionsChange={setOptions}
          onVariantsChange={setVariants}
        />
      </Section>

      <Section title={t("product.pricingInventory")}>
        {markets ? <MarketPricing settings={markets} prices={pricing} rows={marketRows} readOnly={readOnly}
          update={next => setQuotes(previous => {
            const copy = { ...previous };
            for (const code of countries) {
              if (!next[code]) delete copy[code];
              else copy[code] = { ...next[code], items: { ...copy[code]?.items, ...next[code].items } };
            }
            return copy;
          })} /> : <>
        {hasVariants && <p className="md:col-span-2 rounded-md bg-amber-50 p-3 text-sm font-medium text-amber-800">{t("product.variantPriceNotice")}</p>}
        <MoneyField name="price" label={t("product.price")} requiredMark={!hasVariants} value={mainPrice} placeholder={hasVariants ? t("product.variantPrices") : undefined} onChange={(event) => setMainPrice(event.target.value)} required={!hasVariants} disabled={readOnly || hasVariants} />
        <MoneyField name="compare_at_price" label={t("product.compareAtPrice")} help={<CompareAtPriceHelp />} value={mainCompareAtPrice} placeholder={hasVariants ? t("product.variantOriginal") : undefined} onChange={(event) => setMainCompareAtPrice(event.target.value)} disabled={readOnly || hasVariants} />
        </>}
        <Field name="sku" label={t("product.sku")} value={sku} onChange={event => setSku(event.target.value)} disabled={readOnly} />
        <Field name="stock" label={t("product.stock")} requiredMark={!hasVariants} type="number" value={mainStock} placeholder={hasVariants ? t("product.variantStock") : undefined} onChange={(event) => setMainStock(event.target.value)} required={!hasVariants} disabled={readOnly || hasVariants} />
      </Section>
        </div>
        <div className="min-w-0 space-y-5">
          <Section title={zh ? "商品预览" : "Product preview"}>
            <div className="md:col-span-2 min-w-0">
              <div className="flex aspect-[16/10] items-center justify-center overflow-hidden rounded-md bg-panel">
                {cover ? <img src={cover.url} alt={cover.alt_text || title} className="h-full w-full object-contain"/> : <ImageIcon size={36} className="text-stone-400"/>}
              </div>
              <h3 className="mt-3 break-words text-lg font-semibold">{title || t("product.title")}</h3>
              <p className="font-medium text-[#103f27]">{range}</p>
            </div>
          </Section>
      <Section title={t("product.description")}>
        <div className="md:col-span-2">
          <label>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
              <LabelText label={t("product.productOverview")} required />
              <AiProductCopyButton
                images={productImages}
                title={title}
                overviewText={overviewText}
                details={currentDetails}
                target="overview"
                formRef={formRef}
                readOnly={readOnly}
                onApply={(result) => {
                  if (result.title) setTitle(result.title);
                  if (result.overviewText) setOverviewText(result.overviewText);
                }}
              />
            </div>
            <textarea
              value={overviewText}
              onChange={(event) => setOverviewText(event.target.value)}
              disabled={readOnly}
              rows={5}
              className="focus-ring mt-1 w-full rounded-md border border-line bg-white px-4 py-2 text-sm shadow-sm disabled:bg-panel"
            />
          </label>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <p className="text-sm text-slate-500">{t("product.overviewHelp")}</p>
          </div>
        </div>
      </Section>

          <section className="rounded-lg border border-line bg-white p-5">
        <DetailsTable details={details} readOnly={readOnly} onChange={setDetails} />
        <CategoryDetails categoryId={selection.category_id} rows={specs} onChange={setSpecs} readOnly={readOnly} zh={zh} />
          </section>
        </div>
      </div>
      </fieldset>
    </form>
  );
}

function validateForSubmit(title: string, descriptionData: DescriptionData, imageCount: number, hasVariants: boolean, variants: VariantRow[], mainPrice: string, mainStock: string, managed: boolean) {
  const issues: string[] = [];
  if (title.trim().length < 3) issues.push("Please complete Title before submitting.");
  if (!descriptionData.overview.length) issues.push("Please complete Product Overview before submitting.");
  if (!managed && !hasVariants && Number(mainPrice || 0) <= 0) issues.push("Please complete Price before submitting.");
  if (!hasVariants && (!Number.isInteger(Number(mainStock)) || Number(mainStock || -1) < 0)) issues.push("Please complete Stock before submitting.");
  if (hasVariants && !variants.length) issues.push("Please add at least one variant.");
  if (!managed && hasVariants && variants.some((variant) => variant.price === null || variant.price === undefined || Number(variant.price) <= 0)) issues.push("Please complete price for all variants before submitting.");
  if (hasVariants && variants.some((variant) => variant.stock === null || variant.stock === undefined || !Number.isInteger(Number(variant.stock)) || Number(variant.stock) < 0)) issues.push("Please complete stock for all variants before submitting.");
  if (imageCount < 1) issues.push("Please add at least one product image.");
  const missing = ["Colour", "Material", "Assembly"].filter((label) => !descriptionData.details.find((row) => row.label === label)?.value.trim());
  if (missing.length) issues.push("Please complete Colour, Material and Assembly in Details.");
  const incompleteCustomRow = descriptionData.details.find((row) => !row.locked && row.label.trim() && !row.value.trim());
  if (incompleteCustomRow) issues.push("Please complete or remove empty detail rows.");
  return issues;
}

function validateCompareAtPrice(hasVariants: boolean, mainPrice: string, mainCompareAtPrice: string, variants: VariantRow[]) {
  if (hasVariants) {
    const invalidVariant = variants.find((variant) => {
      const compareAtPrice = Number(variant.compare_at_price ?? 0);
      if (!compareAtPrice) return false;
      const price = Number(variant.price ?? 0);
      return !price || compareAtPrice <= price;
    });
    return invalidVariant ? "Compare at price must be higher than price." : null;
  }

  const compareAtPrice = optionalNumber(mainCompareAtPrice);
  if (compareAtPrice === null) return null;
  const price = requiredNumber(mainPrice);
  return !price || compareAtPrice <= price ? "Compare at price must be higher than price." : null;
}

function optionalNumber(value: FormDataEntryValue | string | null) {
  const text = String(value ?? "").trim();
  return text === "" ? null : Number(text);
}

function requiredNumber(value: FormDataEntryValue | string | null) {
  const text = String(value ?? "").trim();
  return text === "" ? 0 : Number(text);
}

async function materializeTemporaryImages(images: ProductImageDraft[], vendorId: string, productId?: string) {
  const temporaryImages = images.filter((image) => image.is_temporary);
  if (!temporaryImages.length) return { images, uploadedStoragePaths: [] };
  if (!vendorId) throw new Error("Could not save AI images because vendor details are missing.");

  const supabase = createClient();
  const materialized: ProductImageDraft[] = [];
  const uploadedStoragePaths: string[] = [];

  for (const image of images) {
    if (!image.is_temporary) {
      materialized.push(image);
      continue;
    }

    const blob = await dataUrlToBlob(image.url);
    const storagePath = `${vendorId}/${productId ?? "pending"}/${crypto.randomUUID()}-ai-generated.png`;
    const { error } = await supabase.storage.from("product-images").upload(storagePath, blob, {
      contentType: blob.type || "image/png",
      upsert: false
    });
    if (error) throw new Error(error.message);
    uploadedStoragePaths.push(storagePath);

    const { data } = supabase.storage.from("product-images").getPublicUrl(storagePath);
    materialized.push({
      ...image,
      url: data.publicUrl,
      storage_path: storagePath,
      is_temporary: false,
      action: "add"
    });
  }

  return { images: materialized, uploadedStoragePaths };
}

async function cleanupUploadedTemporaryImages(paths: string[]) {
  if (!paths.length) return;
  await createClient().storage.from("product-images").remove(paths);
}

async function requestApiJson(input: RequestInfo | URL, init: RequestInit, fallbackError: string): Promise<{ response: Response | null; json: any }> {
  try {
    const response = await fetch(input, init);
    return { response, json: await readApiJson(response) };
  } catch (error) {
    return {
      response: null,
      json: {
        error: fallbackError,
        details: error instanceof Error ? error.message : String(error)
      }
    };
  }
}

function formatApiError(json: any, fallbackError: string, t: (key: any) => string) {
  const error = typeof json?.error === "string" && json.error.trim() ? json.error.trim() : fallbackError;
  const details = typeof json?.details === "string" && json.details.trim() ? json.details.trim() : "";
  const translatedError = translateClientError(error, t);
  const translatedDetails = translateClientError(details, t);
  if (!details || translatedError.includes(translatedDetails)) return translatedError;
  return `${translatedError} ${translatedDetails}`;
}

async function readApiJson(response: Response) {
  const text = await response.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {
      error: response.ok ? "The server returned an invalid response." : `Request failed with status ${response.status}.`
    };
  }
}

async function dataUrlToBlob(dataUrl: string) {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/);
  if (!match) throw new Error("AI image preview is invalid.");
  try {
    const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
    const binary = window.atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    throw new Error("Could not prepare AI image for upload.");
  }
}

const assemblyOptions = ["No", "Yes", "Partial Assembly"] as const;
function assemblyChoice(value: string) {
  return assemblyOptions.find(option => option.toLowerCase() === value.trim().toLowerCase());
}

function detailTags(value: string) {
  const tags = new Map<string, string>();
  for (const part of value.split(/[,，]/)) {
    const text = part.trim();
    if (text && !tags.has(text.toLowerCase())) tags.set(text.toLowerCase(), text[0].toUpperCase() + text.slice(1));
  }
  return [...tags.values()];
}

function DetailTags({ row, readOnly, onChange }: {
  row: DescriptionData["details"][number]; readOnly?: boolean; onChange: (value: string) => void;
}) {
  const { language } = useI18n();
  const [tags, setTags] = useState(() => detailTags(row.value));
  const input = useRef<HTMLInputElement>(null);

  function commit() {
    if (!input.current?.value) return;
    const next = detailTags([...tags, input.current.value].join(", "));
    input.current.value = "";
    setTags(next);
    onChange(next.join(", "));
  }

  return (
    <div className={`mt-1 flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-line px-2 py-1.5 text-sm shadow-sm focus-within:border-emerald-800 focus-within:ring-2 focus-within:ring-emerald-800/10 ${readOnly ? "bg-panel" : "bg-white"}`}
      onClick={event => { if (event.target === event.currentTarget) input.current?.focus(); }}>
      {tags.map(tag => (
        <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-950">
          <span className="break-all">{tag}</span>
          {!readOnly && <button type="button" className="shrink-0 rounded p-0.5 hover:bg-emerald-100"
            aria-label={language === "zh" ? "移除 " + tag : "Remove " + tag}
            onClick={() => {
              const next = tags.filter(item => item !== tag);
              setTags(next);
              onChange(next.join(", "));
              input.current?.focus();
            }}><X size={13} /></button>}
        </span>
      ))}
      {!readOnly && <input ref={input} aria-label={row.label} className="min-w-0 flex-[1_1_6rem] px-1 outline-none"
        placeholder={tags.length ? "" : detailValuePlaceholder(row)} title={detailValueTitle(row)}
        onChange={event => onChange(detailTags([...tags, event.target.value].join(", ")).join(", "))}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          commit();
        }} />}
    </div>
  );
}

function DetailsTable({ details, readOnly, onChange }: { details: DescriptionData["details"]; readOnly?: boolean; onChange: (details: DescriptionData["details"]) => void }) {
  const { t, language } = useI18n();
  function update(rowId: string, patch: Partial<DescriptionData["details"][number]>) {
    onChange(details.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  }

  return (
    <div className="md:col-span-2">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-medium text-ink">{t("product.detailsTable")}</h3>
        {!readOnly && (
          <button type="button" onClick={() => onChange([...details, { id: createDetailRowId(), label: "", value: "" }])} className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold shadow-sm">
            <Plus className="h-4 w-4" /> {t("product.addDetailRow")}
          </button>
        )}
      </div>
      <div className="space-y-3">
        {details.map((row) => (
          <div key={row.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2 [&_label]:min-w-0">
            <label>
              <span className="text-sm font-medium text-slate-700">{t("product.label")}</span>
              <input value={row.label} disabled={readOnly || row.locked} placeholder="e.g. Finish" onChange={(event) => update(row.id, { label: event.target.value })} className="focus-ring mt-1 w-full rounded-md border border-line bg-white px-4 py-2 text-sm shadow-sm disabled:bg-panel" />
            </label>
            <div className="min-w-0">
              <span className="text-sm font-medium text-slate-700">{t("product.value")} {row.locked && !["product-weight", "care-instructions"].includes(row.id) && <span className="text-red-500">*</span>}</span>
              {["dimensions", "product-weight", "care-instructions"].includes(row.id) ? (
                <FurnitureField row={row} readOnly={readOnly} onChange={value => update(row.id, { value })} />
              ) : row.id === "colour" || row.id === "material" ? (
                <DetailTags row={row} readOnly={readOnly} onChange={value => update(row.id, { value })} />
              ) : row.id === "assembly" ? (
                <select aria-label={row.label} value={assemblyChoice(row.value) ?? ""} disabled={readOnly}
                  onChange={event => update(row.id, { value: event.target.value })}
                  className="focus-ring mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm shadow-sm disabled:bg-panel">
                  <option value="" disabled>{row.value || (language === "zh" ? "请选择" : "Select assembly")}</option>
                  {assemblyOptions.map(option => <option key={option} value={option}>
                    {language === "zh" ? ({ No: "不需要安装", Yes: "需要安装", "Partial Assembly": "部分安装" })[option] : option}
                  </option>)}
                </select>
              ) : (
                <input aria-label={row.label || t("product.value")} value={row.value} disabled={readOnly} placeholder="Enter detail value" onChange={(event) => update(row.id, { value: event.target.value })} className="focus-ring mt-1 w-full rounded-md border border-line bg-white px-4 py-2 text-sm shadow-sm disabled:bg-panel" />
              )}
            </div>
            <div className="mt-6 flex items-center justify-center">
              {!row.locked && !readOnly ? (
                <button type="button" onClick={() => onChange(details.filter((detail) => detail.id !== row.id))} className="rounded-md border border-line bg-white p-2 shadow-sm"><Trash2 className="h-4 w-4" /></button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function createDetailRowId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function detailValuePlaceholder(row: DescriptionData["details"][number]) {
  if (row.id === "colour" || row.label === "Colour") return "e.g. Red, Black, Blue";
  if (row.id === "material" || row.label === "Material") return "e.g. Boucle, Velvet, Oak";
  return "Enter detail value";
}

function detailValueTitle(row: DescriptionData["details"][number]) {
  if (row.id === "colour" || row.label === "Colour") return "Enter the product colour or colour options.";
  if (row.id === "material" || row.label === "Material") return "Enter the main product material.";
  return undefined;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="min-w-0 rounded-lg border border-line bg-white p-5"><h2 className="mb-4 font-semibold">{title}</h2><div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">{children}</div></section>;
}

function LabelText({ label, required }: { label: string; required?: boolean }) {
  return <span className="text-sm font-medium text-slate-700">{label} {required && <span className="text-red-500">*</span>}</span>;
}

function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; requiredMark?: boolean }) {
  const { label, requiredMark, ...rest } = props;
  const inputProps = "value" in rest ? rest : { ...rest, defaultValue: rest.defaultValue ?? "" };
  return <label><LabelText label={label} required={requiredMark} /><input {...inputProps} className="focus-ring mt-1 w-full rounded-md border border-line bg-white px-4 py-2 text-sm shadow-sm disabled:bg-panel" /></label>;
}

function ProductTypeAutoField({ value }: { value: string }) {
  const { t } = useI18n();
  return (
    <label>
      <span className="text-sm font-medium text-slate-700">{t("product.productType")}</span>
      <input type="hidden" name="product_type" value={value} />
      <input
        value={value}
        readOnly
        placeholder={t("product.productTypePlaceholder")}
        className="mt-1 w-full rounded-md border border-line bg-panel px-4 py-2 text-sm text-slate-700 shadow-sm"
      />
      <span className="mt-1 block text-xs text-slate-500">{t("product.productTypeHelp")}</span>
    </label>
  );
}

function MoneyField(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; requiredMark?: boolean; help?: React.ReactNode }) {
  const { label, requiredMark, help, ...rest } = props;
  return (
    <label>
      <span className="flex items-center gap-1">
        <LabelText label={label} required={requiredMark} />
        {help}
      </span>
      <div className="mt-1 flex overflow-hidden rounded-md border border-line bg-white shadow-sm focus-within:ring-2 focus-within:ring-slate-900/10">
        <span className="flex items-center border-r border-line bg-panel px-3 text-sm font-semibold text-slate-500">$</span>
        <input {...rest} type="number" step={rest.step ?? "0.01"} className="w-full border-0 bg-white px-3 py-2 text-sm outline-none disabled:bg-panel" />
      </div>
    </label>
  );
}

function CompareAtPriceHelp() {
  const { t } = useI18n();
  return (
    <span className="group relative inline-flex">
      <HelpCircle className="h-4 w-4 cursor-help text-slate-400" />
      <span className="pointer-events-none absolute left-1/2 top-full z-30 mt-2 hidden w-72 -translate-x-1/2 rounded-md border border-line bg-ink px-3 py-2 text-xs font-medium text-white shadow-xl group-hover:block group-focus-within:block">
        {t("product.compareAtPriceHelp")}
      </span>
    </span>
  );
}
