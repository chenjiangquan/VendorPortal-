import { buildDescriptionHtml,normaliseDescriptionData,normaliseOverviewLines } from "@/lib/product-description";
import { archiveShopifyProduct, updateShopifyDraftProduct,shopifyGraphQL } from "@/lib/shopify";
import {inspectProduct} from "@/lib/market-sync";
import {z} from "zod";

const PRODUCT_FIELDS = [
  "title",
  "description",
  "description_data",
  "final_description",
  "product_type",
  "category",
  "category_id",
  "shopify_category_id",
  "tags",
  "price",
  "compare_at_price",
  "cost_price",
  "sku",
  "barcode",
  "stock",
  "seo_title",
  "seo_description",
  "google_product_category",
  "has_variants",
  "options"
];

export async function approveEditRequest(ctx: any, requestId: string) {
  const { data: request } = await ctx.supabase
    .from("product_change_requests")
    .select("*, vendor_products(*)")
    .eq("id", requestId)
    .eq("request_type", "edit")
    .eq("status", "pending")
    .single();

  if (!request) throw new Error("Pending edit request not found.");

  const proposed = request.proposed_data ?? {};
  const shopifyResult = proposed.batchContent ? await applyContent(ctx,request) : await applyFullEdit(ctx,request);
  const { error: requestError } = await ctx.supabase
    .from("product_change_requests")
    .update({ status: "approved", reviewed_by: ctx.profile.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", request.id);
  if (requestError) throw new Error(requestError.message);
  await ctx.supabase.from("activity_logs").insert({
    user_id: ctx.profile.id, vendor_id: request.vendor_id, action: "product_update_request_approved",
    entity_type: "product_change_requests", entity_id: request.id,
    metadata: { product_id: request.product_id, shopify_result: shopifyResult }
  });
  return shopifyResult;
}

async function applyContent(ctx:any,request:any){
 const item=z.object({id:z.uuid(),version:z.string(),skus:z.record(z.uuid(),z.string().trim().min(1).max(100)),overview:z.string().trim().min(1).max(5000).optional()}).parse(request.proposed_data.batchContent);
 const p=request.vendor_products;
 if(p.id!==item.id||p.updated_at!==item.version||p.status!=="shopify_draft"||p.vendor_id!==request.vendor_id)throw Error("Stale product request");
 const remote=await inspectProduct(shopifyGraphQL,p,!p.market_pricing);
 const rows:{id:string;shopify_variant_gid:string}[]=p.has_variants?(await ctx.supabase.from("product_variants").select("id,shopify_variant_gid").eq("product_id",p.id).throwOnError()).data:[p];
 const variants=Object.entries(item.skus).map(([key,sku])=>{
 const id=rows.find(r=>r.id===key)?.shopify_variant_gid;
 if(!id||!remote.variants.nodes.some(n=>n.id===id))throw Error("Unknown variant");
 return {id,inventoryItem:{sku}};
 });
 if(variants.length){
 const data=await shopifyGraphQL<{productVariantsBulkUpdate:{userErrors:unknown[]}}>("mutation($id:ID!,$variants:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$id,variants:$variants){userErrors{message}}}",{id:p.shopify_product_gid,variants});
 if(data.productVariantsBulkUpdate.userErrors.length)throw Error("SKU update failed");
 }
 const patch:Record<string,unknown>={};
 if(item.overview){
 const description_data={...normaliseDescriptionData(p.description_data),overview:normaliseOverviewLines(item.overview)};
 const html=buildDescriptionHtml(description_data);
 const data=await shopifyGraphQL<{productUpdate:{userErrors:unknown[]}}>("mutation($product:ProductUpdateInput!){productUpdate(product:$product){userErrors{message}}}",{product:{id:p.shopify_product_gid,descriptionHtml:html}});
 if(data.productUpdate.userErrors.length)throw Error("Description update failed");
 Object.assign(patch,{description_data,description:html,final_description:html});
 }
 if(p.has_variants){
 for(const [id,sku] of Object.entries(item.skus))await ctx.supabase.from("product_variants").update({sku}).eq("product_id",p.id).eq("id",id).throwOnError();
 }else if(item.skus[p.id])patch.sku=item.skus[p.id];
 if(Object.keys(patch).length)await ctx.supabase.from("vendor_products").update(patch).eq("id",p.id).eq("updated_at",item.version).select("id").single().throwOnError();
 return {updated:true};
}

async function applyFullEdit(ctx:any,request:any){
  const proposed=request.proposed_data;
  const productPatch = Object.fromEntries(PRODUCT_FIELDS.filter((field) => field in proposed).map((field) => [field, proposed[field]]));
  if (proposed.description_data) {
    const html = buildDescriptionHtml(proposed.description_data);
    productPatch.description = html;
    productPatch.final_description = html;
  }

  const { error: updateError } = await ctx.supabase
    .from("vendor_products")
    .update({ ...productPatch, updated_at: new Date().toISOString() })
    .eq("id", request.product_id);
  if (updateError) throw new Error(updateError.message);

  if ("variants" in proposed) {
    const { error: deleteError } = await ctx.supabase.from("product_variants").delete().eq("product_id", request.product_id);
    if (deleteError) throw new Error(deleteError.message);
    if (Array.isArray(proposed.variants) && proposed.variants.length) {
      const { error: insertError } = await ctx.supabase.from("product_variants").insert(
        proposed.variants.map((variant: Record<string, unknown>) => ({
          ...variant,
          product_id: request.product_id,
          vendor_id: request.vendor_id
        }))
      );
      if (insertError) throw new Error(insertError.message);
    }
  }

  if ("product_images" in proposed) {
    const images = Array.isArray(proposed.product_images) ? proposed.product_images : [];
    const { error: deleteImagesError } = await ctx.supabase.from("product_images").delete().eq("product_id", request.product_id);
    if (deleteImagesError) throw new Error(deleteImagesError.message);
    const activeImages = images.filter((image: Record<string, unknown>) => image?.url && image.action !== "remove");
    if (activeImages.length) {
      const { error: insertImagesError } = await ctx.supabase.from("product_images").insert(
        activeImages.map((image: Record<string, unknown>, index: number) => ({
          product_id: request.product_id,
          vendor_id: request.vendor_id,
          url: image.url,
          storage_path: image.storage_path ?? null,
          alt_text: image.alt_text ?? "",
          position: Number(image.position ?? index)
        }))
      );
      if (insertImagesError) throw new Error(insertImagesError.message);
    }
  }

  return updateShopifyDraftProduct(request.product_id);
}

export async function approveDeleteRequest(ctx: any, requestId: string) {
  const { data: request } = await ctx.supabase
    .from("product_change_requests")
    .select("*, vendor_products(*)")
    .eq("id", requestId)
    .eq("request_type", "delete")
    .eq("status", "pending")
    .single();

  if (!request) throw new Error("Pending delete request not found.");

  const shopifyResult = await archiveShopifyProduct(request.product_id);

  const { error: productError } = await ctx.supabase
    .from("vendor_products")
    .update({ status: "archived", shopify_status: "ARCHIVED", updated_at: new Date().toISOString() })
    .eq("id", request.product_id);
  if (productError) throw new Error(productError.message);

  const { error: requestError } = await ctx.supabase
    .from("product_change_requests")
    .update({ status: "approved", reviewed_by: ctx.profile.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", request.id);
  if (requestError) throw new Error(requestError.message);

  await ctx.supabase.from("activity_logs").insert({
    user_id: ctx.profile.id,
    vendor_id: request.vendor_id,
    action: "product_delete_request_approved",
    entity_type: "product_change_requests",
    entity_id: request.id,
    metadata: { product_id: request.product_id, shopify_result: shopifyResult }
  });

  return shopifyResult;
}

export async function rejectProductRequest(ctx: any, requestId: string, adminNote: string) {
  const { data, error } = await ctx.supabase
    .from("product_change_requests")
    .update({ status: "rejected", admin_note: adminNote, reviewed_by: ctx.profile.id, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("status", "pending")
    .select()
    .single();

  if (error) throw new Error(error.message);
  await ctx.supabase.from("activity_logs").insert({
    user_id: ctx.profile.id,
    vendor_id: data.vendor_id,
    action: data.request_type === "edit" ? "product_update_request_rejected" : "product_delete_request_rejected",
    entity_type: "product_change_requests",
    entity_id: data.id,
    metadata: { product_id: data.product_id }
  });
  return data;
}
