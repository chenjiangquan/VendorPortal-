import test from "node:test";
import assert from "node:assert/strict";
import {catalogs,countryAccess,limitCatalogs,requireActiveCatalogs,writePrices} from "../lib/shopify-catalogs.ts";

test("vendor and product must both allow the country", () => {
  assert.deepEqual(countryAccess(["US","CA"],["CA"]),["CA"]);
  assert.deepEqual(countryAccess(["US"],["CA","US"]),["US"]);
  assert.deepEqual(countryAccess([],["US"]),[]);
  assert.deepEqual(countryAccess(["CA"],[]),[]);
  assert.throws(()=>countryAccess(["XX"],["XX"]));
  assert.deepEqual(countryAccess(["DE","FR"],["DE"]),["DE"]);
  assert.deepEqual(countryAccess(["AE","AU"],["AE"]),["AE"]);
  assert.equal(Object.keys(catalogs).length,33);
  for(const [cc,c] of Object.entries(catalogs)){
    if(cc==="other")continue;
    assert.deepEqual(countryAccess([cc],Object.keys(catalogs)),[cc]);
    assert.ok(c.currency && c.priceList && c.market && c.publication);
  }
  for(const field of ["publication","priceList","market"])
    assert.equal(new Set(Object.values(catalogs).map(c=>c[field])).size,33);
});

test("remove fallback publications before allowing another country, only for target ID", async () => {
  const id="gid://shopify/Product/42";
  const included=new Set(["US","other"]);
  const changes=[];
  const graph=async (query,v)=>{
    if(v.filter){
      assert.equal(v.filter,"id:42");
      return Object.fromEntries(Object.keys(catalogs).map(c=>[c,{includedProducts:{nodes:included.has(c)?[{id}]:[]}}]));
    }
    const targets=Object.keys(catalogs).filter(c=>query.includes(c+':publicationUpdate(id:"gid://shopify/Publication/'+catalogs[c].publication+'"'));
    assert.deepEqual(Object.values(v.input),[[id]]);
    for(const code of targets){
      if(v.input.publishablesToRemove) included.delete(code);
      else included.add(code);
    }
    changes.push(targets);
    return Object.fromEntries(targets.map(c=>[c,{userErrors:[]}]));
  };
  await limitCatalogs(graph,id,["CA"]);
  await limitCatalogs(graph,id,["CA"]);
  assert.deepEqual(changes,[["US","other"],["CA"]]);
  await limitCatalogs(graph,id,[]);
  assert.equal(included.size,0);
});

test("do not open another country after a failed removal", async () => {
  const id="gid://shopify/Product/42";
  let writes=0;
  const graph=async (_,v)=>{
    if(v.filter) return Object.fromEntries(Object.keys(catalogs).map(c=>
      [c,{includedProducts:{nodes:c==="DE"?[{id}]:[]}}]));
    writes++;
    assert.deepEqual(v.input,{publishablesToRemove:[id]});
    return {DE:{userErrors:[{message:"Removal failed"}]}};
  };
  await assert.rejects(limitCatalogs(graph,id,["FR"]),/Removal failed/);
  assert.equal(writes,1);
});

test("refuse draft catalogs, extra markets and mismatched price lists", async ()=>{
  const nodes=Object.entries(catalogs).map(([code,c])=>({
    status:"ACTIVE",id:"gid://shopify/Market/"+(c.market||"111"),
    conditions:{regionsCondition:{regions:{nodes:[{code}]}}},
    catalogs:{nodes:[{status:"ACTIVE",publication:{id:"gid://shopify/Publication/"+c.publication},
      priceList:c.priceList?{currency:c.currency,id:"gid://shopify/PriceList/"+c.priceList}:null}]}
  }));
  const graph=async()=>({markets:{nodes,pageInfo:{hasNextPage:false}}});
  await requireActiveCatalogs(graph);
  nodes.push({...nodes[0],id:"gid://shopify/Market/888"});
  await assert.rejects(requireActiveCatalogs(graph));
  nodes.pop();
  const list=nodes[0].catalogs.nodes[0];
  list.status="DRAFT";
  await assert.rejects(requireActiveCatalogs(graph));
  list.status="ACTIVE";
  list.priceList.currency="GBP";
  await assert.rejects(requireActiveCatalogs(graph));
});

test("reject mismatched fixed price on readback",async()=>{
  const graph=async (_,v)=>v.prices?{priceListFixedPricesAdd:{userErrors:[]}}:
    {priceList:{prices:{nodes:[{variant:{id:"v"},price:{amount:"749",currencyCode:"USD"}}]}}};
  await assert.rejects(writePrices(graph,"CA","gid://shopify/Product/42",
    [{variantId:"v",price:{amount:"580",currencyCode:"USD"}}]),/verification failed/);
});
