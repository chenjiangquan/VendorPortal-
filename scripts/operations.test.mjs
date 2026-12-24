import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { splitOrder } from "../lib/order-split.ts";
import { headers, parseProducts } from "../lib/product-import.ts";

const money = (amount) => ({ shopMoney: { currencyCode: "GBP", amount: String(amount) } });
const vendor = { id: crypto.randomUUID(), shopify_vendor_name: "A", commission_rate: 5 };
const second = { ...vendor, id: crypto.randomUUID(), shopify_vendor_name: "B" };
const now = new Date().toISOString();
const line = {
  id: "a",
  title: "Bed",
  quantity: 2,
  currentQuantity: 2,
  vendor: "A",
  sku: "A",
  originalTotalSet: money(100),
  discountAllocations: [{ allocatedAmountSet: money(10) }],
};
const order = {
  id: "gid://shopify/Order/1",
  legacyResourceId: "1",
  name: "#1",
  displayFinancialStatus: "AUTHORIZED",
  updatedAt: now,
  createdAt: now,
  totalRefundedSet: money(0),
  totalOutstandingSet: money(0),
  refunds: [],
  fulfillments: [],
  lines: [line],
};
test("splits, holds ambiguous lines, uses last complete delivery and subtracts only item refunds", () => {
  const split = splitOrder(
    { ...order, lines: [line, { ...line, id: "b", vendor: "B" }] },
    [vendor, second],
    new Map(),
  );
  assert.equal(split.parts.length, 2);
  assert.ok(splitOrder({ ...order, totalOutstandingSet: money(1) }, [vendor], new Map()).hold);
  assert.equal(split.parts[0].net, "90.00");
  assert.equal(splitOrder(order, [vendor, vendor], new Map()).unmatched.length, 1);
  const parcel = { status: "SUCCESS", deliveredAt: now, items: [{ quantity: 1, lineItem: { id: "a" } }] };
  assert.equal(splitOrder({ ...order, fulfillments: [parcel] }, [vendor], new Map()).parts[0].delivery, null);
  const refund = splitOrder(
    {
      ...order,
      fulfillments: [parcel],
      lines: [{ ...line, currentQuantity: 1 }],
      totalRefundedSet: money(45),
      refunds: [
        { items: [{ quantity: 1, lineItem: { id: "a" }, subtotalSet: money(45), totalTaxSet: money(0) }] },
      ],
    },
    [vendor],
    new Map(),
  );
  assert.equal(refund.hold, false);
  assert.equal(refund.parts[0].delivery, now);
  assert.equal(refund.parts[0].net, "45.00");
});
const row = ["G", "Oak Bench", "Benches", "A", "Red", "M", "Oak", "No", "22", "30", "0", "2kg", "Oak bench"];
function group(sku = "B") {
  return parseProducts(
    [headers, row, [...row.slice(0, 3), sku, "Blue", ...row.slice(5)]],
    ["G/10.jpg", "G/2.jpg"],
    [],
  )[0];
}
test("bulk import groups variants and rejects duplicate SKUs", () => {
  assert.deepEqual(group().paths, ["G/2.jpg", "G/10.jpg"]);
  assert.equal(group().product.variants.length, 2);
  assert.equal(group().errors.length, 0);
  assert.ok(group("a").errors.length);
});
test("migration, notification dedupe, capture, delivery boundary, manual settlement and reversal", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role; create schema auth; create table auth.users(id uuid primary key);",
    );
    for (const name of [
      "001_initial_schema",
      "005_product_description_and_variants",
      "011_make_product_price_nullable_for_variants",
      "015_operations",
    ]) {
      await db.exec(
        readFileSync("supabase/migrations/" + name + ".sql", "utf8").replace(
          "create extension if not exists pgcrypto;",
          "",
        ),
      );
    }
    const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
    await one("insert into vendors(id,company_name,email) values($1,'A','a@example.org')", [vendor.id]);
    const doc = JSON.stringify({
      ...group().product,
      pending_images: [{ url: "https://example.org/a.jpg", position: 0 }],
    });
    await one("select import_draft($1,$2)", [vendor.id, doc]);
    await assert.rejects(one("select import_draft($1,$2)", [vendor.id, doc]), /Duplicate SKU/);
    await db.exec("update order_sync_state set live_from=now()-interval '1 day'");
    async function apply(status, at = null, value = "90") {
      const { revision } = await one("insert into order_jobs(gid) values($1) returning revision", [order.id]);
      const payload = splitOrder(order, [vendor], new Map());
      Object.assign(payload.parts[0], { delivery: at, net: value });
      await one("select apply_order($1)", [
        JSON.stringify({ ...payload, revision, displayFinancialStatus: status }),
      ]);
      await db.exec("delete from order_jobs");
    }
    await apply("AUTHORIZED");
    await apply("AUTHORIZED");
    assert.equal(Number((await one("select count(*) n from order_mail")).n), 1);
    const available = async () => (await one("select eligible from settlement_rows")).eligible;
    assert.equal(await available(), false);
    await apply("PAID", new Date(Date.now() - 13 * 86400000));
    assert.equal(await available(), false);
    await apply("PAID", new Date(Date.now() - 14 * 86400000));
    assert.equal(await available(), true);
    const create = () => one("select create_payout($1,'GBP',$1,85.5) id", [vendor.id]);
    const b = await create();
    await assert.rejects(create());
    const pay = () => one("select finish_payout($1,$2,'bank-1')", [b.id, vendor.id]);
    await pay();
    await assert.rejects(pay());
    await assert.rejects(create());
    await apply("REFUNDED", null, "0");
    assert.equal(Number((await one("select balance from settlement_rows")).balance), -85.5);
  } finally {
    await db.close();
  }
});
