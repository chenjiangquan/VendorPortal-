import { createAdminClient } from "@/lib/supabase/admin";
import { enabledMarkets, priceKey, pricingIssue, pricingSchema, total, type Settings } from "./market-pricing";
import { marketSettings } from "./vendor-markets";
import { catalogs, countryAccess, includedCollection, includedTag, limitCatalogs, requireActiveCatalogs, writePrices } from "./shopify-catalogs";
import type { shopifyGraphQL } from "./shopify";

type Graph = typeof shopifyGraphQL;
type PortalProduct = {
  id: string; vendor_id: string; market_pricing: unknown; shopify_product_gid: string;
};
type Remote = {
  status: string; tags: string[]; inCollection: boolean;
  owner: {value:string} | null; source: {value:string} | null;
  variants: {pageInfo:{hasNextPage:boolean}; nodes:{id:string;price:string;compareAtPrice:string|null; selectedOptions:{value:string}[]}[]};
};

export async function inspectProduct(graph: Graph, product: PortalProduct, legacy = false) {
  const { product: remote } = await graph<{product:Remote}>(`query($id:ID!, $collection:ID!){
    product(id:$id){
      status tags inCollection(id:$collection)
      owner:metafield(namespace:"vendor_portal",key:"vendor_id"){value}
      source:metafield(namespace:"vendor_portal",key:"product_id"){value}
      variants(first:100){pageInfo{hasNextPage} nodes{id price compareAtPrice selectedOptions{value}}}
    }
  }`, {id:product.shopify_product_gid, collection:includedCollection});
  if (remote?.owner?.value !== product.vendor_id || remote.source?.value !== product.id ||
      (!legacy && (!remote.tags.includes(includedTag) || !remote.inCollection)))
    throw Error("Cannot verify Shopify product ownership and shipping group.");
  return remote;
}

export async function syncDraftMarkets(graph: Graph, product: PortalProduct & {has_variants:boolean}) {
  const gid = product.shopify_product_gid;
  const remote = await inspectProduct(graph, product);
  if (remote.status !== "DRAFT") throw Error("Expected an unpublished Shopify draft.");
  await limitCatalogs(graph, gid, []);
  const variants = remote.variants.nodes;
  if (remote.variants.pageInfo.hasNextPage || !variants.length || (!product.has_variants && variants.length !== 1))
    throw Error("Unexpected Shopify variant count.");
  const rows = variants.map(v => {
    const [option1_value, option2_value, option3_value] = product.has_variants ? v.selectedOptions.map(o => o.value) : [];
    return {option1_value, option2_value, option3_value};
  });
  const pricing = pricingSchema.parse(product.market_pricing);
  const enabled = enabledMarkets(await marketSettings(product.vendor_id));
  const error = pricingIssue(pricing, enabled, rows, true);
  if (error) throw Error(error);
  const allowed = countryAccess(Object.keys(pricing), enabled);
  for (const code of allowed) {
    await writePrices(graph, code, gid, variants.map((variant, index) => {
      const item = pricing[code].items[priceKey(rows[index])];
      const money = (amount:string) => ({amount:total(amount,item.shipping),currencyCode:pricing[code].currency});
      return { variantId:variant.id, price:money(item.price), ...(item.compare && {compareAtPrice:money(item.compare)}) };
    }));
  }
  await limitCatalogs(graph, gid, allowed);
}

export async function updateMarketAccess(graph: Graph, vendor: string, settings: Settings, previous: Settings) {
  await requireActiveCatalogs(graph);
  const db = createAdminClient();
  const enabled = enabledMarkets(settings);
  for (let start = 0; ; start += 100) {
    const {data, error} = await db.from("vendor_products")
      .select("id,vendor_id,shopify_product_gid,market_pricing")
      .eq("vendor_id", vendor).not("market_pricing","is",null).not("shopify_product_gid","is",null)
      .order("id").range(start,start+99);
    if (error) throw error;
    for (const product of data) {
      const quoted = Object.keys(pricingSchema.parse(product.market_pricing));
      if (!quoted.some(code => !!previous[code]?.enabled !== !!settings[code]?.enabled)) continue;
      const remote = await inspectProduct(graph, product);
      const allowed = countryAccess(quoted, enabled);
      // A country cannot be re-opened using Shopify's converted fallback price.
      for (const code of allowed) {
        const { priceList } = await graph<{priceList:{prices:{nodes:{variant:{id:string}}[]}}}>(`
          query($id:ID!,$query:String!){priceList(id:$id){prices(first:100,query:$query,originType:FIXED){nodes{variant{id}}}}}
        `, {id:"gid://shopify/PriceList/"+catalogs[code].priceList,query:"product_id:"+product.shopify_product_gid.split("/").pop()});
        const ids = new Set(priceList.prices.nodes.map(p=>p.variant.id));
        if (remote.variants.pageInfo.hasNextPage || remote.variants.nodes.some(v=>!ids.has(v.id)))
          throw Error("Missing fixed price");
      }
      await limitCatalogs(graph, product.shopify_product_gid, allowed);
    }
    if (data.length < 100) break;
  }
}
