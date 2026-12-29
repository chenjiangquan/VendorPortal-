import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { priceKey } from "../lib/market-pricing.ts";
registerHooks({
  resolve(name, ctx, next) {
    return next(name === "./market-pricing" ? name + ".ts" : name, ctx);
  },
});
const { quotePrice, plan, adjust, changeSchema, delivered } = await import("../lib/product-batch.ts");
const id = crypto.randomUUID(),
  key = priceKey({});
const us = { currency: "USD", items: { [key]: { price: "500", shipping: "50", compare: "650" } } };
const p = { id, updated_at: "v1", market_pricing: { US: us }, vendor_paused: false };
const settings = {
  US: { enabled: true, shipping: "50" },
  CA: { enabled: true, shipping: "70" },
  GB: { enabled: false, shipping: "15" },
};
const input = { id, version: "v1", rows: [] };
const apply = (change, product = p, t) =>
  plan(product, changeSchema.parse({ ...input, ...change }), settings, t).patch;
test("adjust price without marking up delivery or modifying original", () => {
  const item = apply({ country: "US", rows: [{ id, price: adjust("500", "percent", "10") }] }).markets.US
    .items[key];
  assert.equal(delivered(item), "600.00");
  assert.equal(delivered(us.items[key]), "550.00");
  assert.equal(adjust("500", "add", "-10", true), "490.99");
  assert.equal(apply({ country: "US", rows: [{ id, compare: "" }] }).markets.US.items[key].compare, "");
});
test("require complete quotes for each new country, protect last active country", () => {
  assert.throws(() => apply({ country: "CA" }));
  assert.throws(() => apply({ country: "GB", rows: [{ id, price: "8" }] }));
  assert.throws(() => apply({ country: "US", remove: true }));
  const m = apply({ country: "CA", rows: [{ id, price: "800" }] }).markets;
  assert.equal(delivered(m.CA.items[key]), "870.00");
  assert.deepEqual(apply({ country: "US", remove: true }, { ...p, market_pricing: m }).markets, { CA: m.CA });
});
test("template versions, zero shipping and manual override", () => {
  const t = { id: crypto.randomUUID(), revision: crypto.randomUUID(), rates: { US: "0" } };
  const c = { template: t.id, revision: t.revision };
  assert.throws(() => apply(c, p, { ...t, revision: crypto.randomUUID() }));
  assert.throws(() => apply(c, p, { ...t, rates: {} }));
  const m = apply(c, p, t).markets;
  assert.equal(m.US.template, t.id);
  assert.equal(m.US.items[key].shipping, "0");
  assert.equal(
    apply({ country: "US", shipping: "80" }, { ...p, market_pricing: m }).markets.US.template,
    undefined,
  );
});
test("all variants share delivery and keep individual prices", () => {
  const rows = ["A", "B"].map((option1_value) => ({ id: crypto.randomUUID(), option1_value }));
  const items = Object.fromEntries(
    rows.map((r, i) => [priceKey(r), { price: String(100 + i), shipping: "15", compare: "" }]),
  );
  const result = apply(
    { country: "US", shipping: "25" },
    { ...p, has_variants: true, product_variants: rows, market_pricing: { US: { currency: "USD", items } } },
  );
  assert.deepEqual(Object.values(result.markets.US.items).map(delivered), ["125.00", "126.00"]);
});
test("legacy pricing, inventory and publication are independent", () => {
  const product = { ...p, market_pricing: null, price: 25, compare_at_price: null };
  assert.deepEqual(apply({ rows: [{ id, price: "50" }] }, product), { price: 50, compare: null });
  assert.deepEqual(apply({ rows: [{ id, stock: 0, before: 8 }] }, product), { stock: 0 });
  assert.throws(() => apply({ country: "US", shipping: "2" }, product));
  assert.throws(() => apply({ pause: false }, product));
  assert.deepEqual(apply({ pause: true }, product), { paused: true, status: "DRAFT" });
  assert.deepEqual(apply({ pause: false }, { ...product, vendor_paused: true }), {
    paused: false,
    status: "ACTIVE",
  });
});
test("reject stale, foreign and invalid input", () => {
  for (const bad of [
    { id: crypto.randomUUID() },
    { version: "v2" },
    { rows: [{ id: crypto.randomUUID(), stock: 2, before: 0 }] },
    { rows: [{ id, stock: -1 }] },
    { country: "US", rows: [{ id, price: "700" }] },
    { country: "US", shipping: "-1" },
  ])
    assert.throws(() => apply(bad));
});
test("quick quotes convert only base prices and round once", () => {
  assert.equal(quotePrice("500",1,0,"USD"),"500.00");
  assert.equal(quotePrice("500",0.78,0,"GBP"),"390.00");
  assert.equal(quotePrice("500",0.78,10,"GBP"),"429.00");
  assert.equal(quotePrice("500",0,0,"GBP"),"");
  assert.equal(quotePrice("500",1,-100,"USD"),"");
});
test("missing-only quotes preserve prior shipping and reject stale or ineligible products", () => {
  const change={country:"CA",missingOnly:true,shipping:"70",rows:[{id,price:"500"}]};
  const m=apply(change).markets;
  assert.deepEqual(m.US,us);
  assert.equal(delivered(m.CA.items[key]),"570.00");
  for(const product of [{...p,market_pricing:null},{...p,market_pricing:m},{...p,vendor_paused:true},{...p,updated_at:"v2"}])
    assert.throws(()=>apply(change,product));
  assert.throws(()=>apply({...change,shipping:"45"}));
  const t={id:crypto.randomUUID(),revision:crypto.randomUUID(),rates:{US:"90",CA:"25"}};
  const request={...change,template:t.id,revision:t.revision,shipping:"25"};
  const linked=apply(request,p,t).markets;
  assert.deepEqual(linked.US,us);
  assert.equal(linked.CA.template,t.id);
  assert.equal(delivered(linked.CA.items[key]),"525.00");
  assert.throws(()=>apply(request,p,{...t,revision:crypto.randomUUID()}));
});
test("missing-only requires every variant before a new market can be added", () => {
  const variants = ["180", "200"].map(option1_value => ({id:crypto.randomUUID(), option1_value}));
  const product = {...p, has_variants:true, product_variants:variants, market_pricing:{US:{
    currency:"USD", items:Object.fromEntries(variants.map(v=>[priceKey(v),us.items[key]]))
  }}};
  const change = {country:"CA",missingOnly:true,shipping:"70",rows:variants.map(v=>({id:v.id,price:"500"}))};
  assert.throws(()=>apply({...change,rows:change.rows.slice(1)},product));
  const result = apply(change,product);
  assert.deepEqual(result.markets.US,product.market_pricing.US);
  assert.equal(Object.keys(result.markets.CA.items).length,2);
});
test("quick quotes use per-variant tiers and reject changed fees", () => {
  const variants = ["small", "large"].map(option1_value => ({id:crypto.randomUUID(), option1_value}));
  const product = {...p, has_variants:true, product_variants:variants, market_pricing:{US:{
    currency:"USD", items:Object.fromEntries(variants.map(v=>[priceKey(v),us.items[key]]))
  }}};
  const rule={enabled:true,shipping:"0",tiers:[{below:"200",shipping:"30"}]};
  const change=changeSchema.parse({...input,country:"CA",missingOnly:true,rows:variants.map((r,i)=>({id:r.id,price:i?"200":"199",expectedShipping:i?"0":"30"}))});
  const result=plan(product,change,{...settings,CA:rule}).patch.markets;
  assert.deepEqual(result.US,product.market_pricing.US);
  assert.deepEqual(variants.map(v=>result.CA.items[priceKey(v)].shipping),["30","0"]);
  assert.throws(()=>plan(product,change,{...settings,CA:{...rule,shipping:"10"}}));
});
test("save countries together with shared stock and validate each market", () => {
  const a = {country:"US", rows:[{id,price:"510"}]};
  const b = {country:"CA", rows:[{id,price:"600",expectedShipping:"70"}]};
  const patch = apply({markets:[a,b],rows:[{id,stock:9,before:2}]});
  assert.equal(patch.stock,9);
  assert.equal(delivered(patch.markets.US.items[key]),"560.00");
  assert.equal(delivered(patch.markets.CA.items[key]),"670.00");
  for (const bad of [a,{...b,country:"GB"},{...b,rows:[]},{...b,rows:[{id,stock:2}]},
    {...b,rows:[{id,price:"600",expectedShipping:"0"}]}])
    assert.throws(()=>apply({markets:[a,bad]}));
  assert.equal(us.items[key].price,"500");
});
