import markets from "./market-catalogs.json" with { type: "json" };

// The shared parent catalog must never include a country-priced product.
export const catalogs = {
  ...markets,
  other: { publication: "361530065239", priceList: "", market: "112164602199", currency: "" }
};
export const includedTag = "dsh-us-ca-included-v1";
export const includedCollection = "gid://shopify/Collection/707080323415";
type Code = keyof typeof catalogs;
type Graph = <T>(query: string, variables?: Record<string, unknown>) => Promise<T>;
type Money = { amount: string; currencyCode: string };
type Fixed = { variantId: string; price: Money; compareAtPrice?: Money };
type Result = { userErrors: { message: string }[] };
type Membership = Record<Code, { includedProducts: { nodes: { id: string }[] } }>;
const codes = Object.keys(catalogs) as Code[];

type Market = {
  id: string; status: string;
  conditions: {regionsCondition?: {regions:{nodes:{code:string}[]}}};
  catalogs: {nodes:{status:string; publication:{id:string}|null; priceList:{id:string;currency:string}|null}[]};
};

export async function requireActiveCatalogs(graph:Graph) {
  const {markets} = await graph<{markets:{pageInfo:{hasNextPage:boolean};nodes:Market[]}}>(`query {
    markets(first:50){pageInfo{hasNextPage} nodes{id status
      conditions{regionsCondition{regions(first:3){nodes{...on MarketRegionCountry{code}}}}}
      catalogs(first:3){nodes{status publication{id} priceList{id currency}}}
    }}
  }`);
  const pending = new Set(codes);
  for (const market of markets.nodes) {
    if (market.status !== "ACTIVE") continue;
    const regions = market.conditions.regionsCondition?.regions.nodes.map(r=>r.code).sort().join(",");
    const lists = market.catalogs.nodes.filter(l=>l.status==="ACTIVE");
    if (market.id === "gid://shopify/Market/112161915223" && regions === "CA,US" && !lists.length) continue;
    const code = codes.find(c => market.id === "gid://shopify/Market/"+catalogs[c].market);
    if (!code || market.catalogs.nodes.length >= 3) throw Error("Unexpected Shopify market");
    const list = lists[0];
    const expected = catalogs[code];
    if (lists.length !== 1 || list.status !== "ACTIVE" ||
        list.publication?.id !== "gid://shopify/Publication/"+expected.publication ||
        (code !== "other" && (regions !== code || list.priceList?.currency !== expected.currency ||
          list.priceList.id !== "gid://shopify/PriceList/"+expected.priceList)))
      throw Error("Unexpected Shopify sales market or catalog");
    pending.delete(code);
  }
  if (pending.size || markets.pageInfo.hasNextPage) throw Error("Shopify market coverage incomplete");
}

export function countryAccess(quoted: string[], enabled: string[]) {
  if (quoted.some(code => !Object.hasOwn(markets, code))) throw Error("Unsupported product market");
  return codes.filter(code => code !== "other" && quoted.includes(code) && enabled.includes(code));
}

function check(result: Result) {
  if (result.userErrors.length) throw Error(result.userErrors.map(e => e.message).join("; "));
}

export async function membership(graph: Graph, gid: string) {
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(gid)) throw Error("Invalid Shopify ID");
  const query = codes.map(code => `${code}: publication(id:"gid://shopify/Publication/${catalogs[code].publication}") {
    includedProducts(first:2, query:$filter){nodes{id}}
  }`).join("\n");
  const data = await graph<Membership>(`query($filter:String!){${query}}`, {filter:"id:"+gid.split("/").pop()});
  return codes.filter(code => data[code].includedProducts.nodes.some(row => row.id === gid));
}

export async function limitCatalogs(graph: Graph, gid: string, allowed: Code[]) {
  const current = await membership(graph, gid);
  await setIncluded(graph, gid, current.filter(c => !allowed.includes(c)), false);
  await setIncluded(graph, gid, allowed.filter(c => !current.includes(c)), true);
  for (let attempt = 0; attempt < 4; attempt++) {
    const actual = await membership(graph, gid);
    if (actual.every(c => allowed.includes(c)) && actual.length === allowed.length) return;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw Error("Shopify catalog membership not confirmed. Keep product in draft.");
}

async function setIncluded(graph: Graph, gid: string, targets: Code[], include: boolean) {
  if (!targets.length) return;
  if (include && targets.includes("other")) throw Error("Cannot add to other markets");
  const fields = targets.map(code =>
    `${code}:publicationUpdate(id:"gid://shopify/Publication/${catalogs[code].publication}",input:$input){userErrors{message}}`
  );
  const data = await graph<Record<Code, Result>>(`mutation($input:PublicationUpdateInput!){${fields.join("\n")}}`, {
    input: include ? {publishablesToAdd:[gid]} : {publishablesToRemove:[gid]}
  });
  for (const code of targets) check(data[code]);
}

export async function writePrices(graph: Graph, code: Code, gid: string, prices: Fixed[]) {
  if (!catalogs[code].priceList || !prices.length || prices.length > 100) throw Error("Invalid price list or variant count");
  if (prices.some(p=>p.price.currencyCode !== catalogs[code].currency ||
    (p.compareAtPrice && p.compareAtPrice.currencyCode !== catalogs[code].currency))) throw Error("Incorrect market currency");
  const id = "gid://shopify/PriceList/" + catalogs[code].priceList;
  const data = await graph<{priceListFixedPricesAdd:Result}>(`mutation($id:ID!,$prices:[PriceListPriceInput!]!){
    priceListFixedPricesAdd(priceListId:$id,prices:$prices){userErrors{message}}
  }`, {id,prices});
  check(data.priceListFixedPricesAdd);
  type ReadPrice = {variant:{id:string}; price:Money; compareAtPrice:Money|null};
  const read = await graph<{priceList:{prices:{nodes:ReadPrice[]}}}>(`query($id:ID!,$filter:String!){
    priceList(id:$id){prices(first:100,originType:FIXED,query:$filter){
      nodes{variant{id} price{amount currencyCode} compareAtPrice{amount currencyCode}}
    }}
  }`, {id,filter:"product_id:"+gid.split("/").pop()});
  const actual = read.priceList.prices.nodes;
  for (const row of prices) {
    const match = actual.find(p => p.variant.id === row.variantId);
    if (!match || match.price.currencyCode !== catalogs[code].currency || Number(match.price.amount) !== Number(row.price.amount) ||
        Number(match.compareAtPrice?.amount ?? 0) !== Number(row.compareAtPrice?.amount ?? 0))
      throw Error(code + " price verification failed");
  }
}
