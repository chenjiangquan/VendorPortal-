import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { priceKey } from "../lib/market-pricing.ts";
registerHooks({
  resolve(name, ctx, next) {
    return next(name === "./market-pricing" ? name + ".ts" : name, ctx);
  },
});
const { plan, adjust, changeSchema, delivered } = await import("../lib/product-batch.ts");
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
