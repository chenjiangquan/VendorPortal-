import test from "node:test";
import assert from "node:assert/strict";
import { priceKey, total, pricingIssue, pricingSchema, settingsSchema, workbookPricing } from "../lib/market-pricing.ts";
import { headers, parseProducts, productExample } from "../lib/product-import.ts";

test("one workbook produces one draft group with separate US and CA delivery amounts", () => {
  const example = [...productExample];
  example[0] = "A001";
  example[8] = "500";
  const second = [...example];
  second[3] = "SOFA-200";
  second[5] = "200cm";
  const groups = parseProducts([headers, example, second], [], []);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].errors, []);
  const variants = groups[0].product.variants;
  assert.equal(variants.length, 2);
  const settings = {
    US: { enabled: true, shipping: "50" }, CA: { enabled: true, shipping: "80" },
    GB: { enabled: true, shipping: "0" }, AU: { enabled: false, shipping: "0" },
  };
  const prices = workbookPricing(["US","CA"], settings, variants);
  assert.equal(pricingIssue(prices, ["US","CA"], variants, true), undefined);
  for (const variant of variants) {
    const key = priceKey(variant);
    assert.equal(total(prices.US.items[key].price, prices.US.items[key].shipping), "550.00");
    assert.equal(total(prices.CA.items[key].price, prices.CA.items[key].shipping), "580.00");
  }
  for (const codes of [[], ["US","GB"], ["AU"]]) assert.throws(() => workbookPricing(codes, settings, variants));
  assert.equal(workbookPricing(["GB"], settings, [{ price: 20 }]).GB.items[priceKey({})].shipping, "0");
});

const rows = [{ option1_value: "180cm" }, { option1_value: "200cm" }];
const item = { price: "500", shipping: "50", compare: "" };
const quotes = { US: { currency: "USD", items: Object.fromEntries(rows.map(v => [priceKey(v), item])) } };

test("unpriced draft allowed; submitting or pricing with no country is blocked", () => {
  assert.equal(pricingIssue({}, [], rows, false), undefined);
  assert.ok(pricingIssue({}, [], rows, true));
  assert.ok(pricingIssue(quotes, [], rows, false));
  assert.ok(pricingIssue(quotes, ["CA"], rows, true));
  assert.ok(!settingsSchema.safeParse({ XX: { shipping:"0",enabled:true } }).success);
});

test("quotes belong to variants even if their order changes", () => {
  assert.equal(pricingIssue(quotes, ["US"], [...rows].reverse(), true), undefined);
  assert.ok(pricingIssue(quotes, ["US"], [...rows, {option1_value:"220cm"}], true));
  assert.ok(pricingIssue(quotes, ["US"], [rows[0], rows[0]], true));
  assert.ok(pricingIssue({US:{...quotes.US,currency:"GBP"}}, ["US"], rows, true));
});

test("delivery is explicit and included once per unit", () => {
  assert.equal(total("500", "50"), "550.00");
  assert.equal(total("12.01","0.09"), "12.10");
  const quote = shipping => ({ US: { currency: "USD", items: { [priceKey({})]: {...item,shipping} } } });
  assert.equal(pricingIssue(quote("0"), ["US"], [{}], true), undefined);
  assert.ok(pricingIssue(quote(""), ["US"], [{}], true));
  for (const s of ["-1", "0.001", "1e4"]) assert.ok(!pricingSchema.safeParse(quote(s)).success);
});
test("tier boundaries use item price before shipping and apply per variant", () => {
  const tiers = [{below:"200",shipping:"30"},{below:"500",shipping:"15"}];
  const US = {enabled:true,shipping:"0",tiers};
  const settings = settingsSchema.parse({ US });
  const rows = [199.99,200,499.99,500,800].map(price => ({price,option1_value:String(price)}));
  const {items} = workbookPricing(["US"],settings,rows).US;
  assert.deepEqual(rows.map(r=>items[priceKey(r)].shipping),["30","15","15","0","0"]);
  for (const bad of [[tiers[1],tiers[0]], [tiers[0],tiers[0]], [{below:"0",shipping:"2"}], [{below:"10",shipping:""}]]) {
    assert.equal(settingsSchema.safeParse({US:{...US,tiers:bad}}).success,false);
  }
});
