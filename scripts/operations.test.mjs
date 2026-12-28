import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { splitOrder } from "../lib/order-split.ts";
import { headers, parseProducts, productExample } from "../lib/product-import.ts";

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
test("template example is optional, position independent and excluded from the product limit", () => {
  const parse = (...rows) => parseProducts([headers, ...rows], ["G/01.jpg"], []);
  assert.deepEqual(parse(productExample), []);
  assert.deepEqual(parse(productExample, row), parse(row));
  assert.deepEqual(parse(row, [...productExample, "", ""]), parse(row));
  assert.equal(
    parse([...productExample.slice(0, 3), "MY-SKU", ...productExample.slice(4)])[0].product.sku,
    "MY-SKU",
  );
  assert.match(parse(productExample, [...row.slice(0, 3), "", ...row.slice(4)])[0].errors[0], /^3: SKU/);
  const full = Array.from({ length: 1000 }, (_, i) => [String(i), ...row.slice(1)]);
  assert.equal(parse(productExample, ...full).length, 1000);
  assert.throws(() => parse(row, ...full), /1,000/);
});
test("ZIP import keeps all 13 product photos in order", () => {
  const paths = Array.from({ length: 13 }, (_, i) => "G/" + (i + 1) + ".jpg");
  const [item] = parseProducts([headers, row], paths, []);
  assert.deepEqual(item.errors, []);
  assert.deepEqual(item.paths, paths);
});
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
      "010_inventory_and_category_fields",
      "011_make_product_price_nullable_for_variants",
      "015_operations",
      "016_order_assignment",
      "017_vendor_workspace",
      "018_atomic_product_draft",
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
    const revision = crypto.randomUUID();
    await one("insert into product_autosaves values($1,$2,'{}')", [vendor.id, revision]);
    await db.exec(readFileSync("supabase/migrations/019_multiple_product_autosaves.sql", "utf8"));
    await db.exec(readFileSync("supabase/migrations/020_vendor_markets.sql", "utf8"));
    await db.exec("begin");
    const rates = { US: {currency:"USD", items:{ '["","",""]': { price:"500", shipping:"50", compare:"" } }} };
    const marketDoc = { title:"US sofa", market_pricing:rates, price:null, stock:3, variants:[], has_variants:false, pending_images:[] };
    const managed = await one("select create_market_draft($1,null,$2,'[]','[]') product", [vendor.id, JSON.stringify(marketDoc)]);
    assert.deepEqual(managed.product.market_pricing, rates);
    assert.equal(managed.product.price, null);
    const imported = await one("select import_market_draft($1,$2) id", [vendor.id, JSON.stringify({...marketDoc,sku:"market-1"})]);
    assert.deepEqual((await one("select market_pricing from vendor_products where id=$1",[imported.id])).market_pricing, rates);
    await db.exec("rollback");
    const otherDraft = await one("insert into product_autosaves(vendor_id,revision,snapshot) values($1,gen_random_uuid(),'{}') returning id", [vendor.id]);
    const createDraft = (photos) => one("select create_vendor_draft($1,null,$2,$3,$4,$5) product", [
      vendor.id, JSON.stringify({ title: "Atomic draft", price: 199.99, stock: 14, tags: ["Oak"] }),
      JSON.stringify([{ sku: "test-180", stock: 14, price: 199.99 }]), JSON.stringify(photos), revision,
    ]);
    const photo = { url: "https://example.org/01.jpg" };
    await assert.rejects(createDraft([photo, { url: null }]), /null value.*url/);
    for (const table of ["vendor_products", "product_variants", "product_images", "activity_logs"]) {
      assert.equal((await one(`select count(*)::int n from ${table}`)).n, 0, table);
    }
    const { product } = await createDraft([photo]);
    await assert.rejects(createDraft([photo]), /Draft changed/);
    assert.deepEqual((await db.query("select id from product_autosaves")).rows, [otherDraft]);
    assert.equal(product.status, "draft");
    assert.equal(product.market_pricing, null);
    assert.equal(Number(product.price), 199.99);
    assert.deepEqual(product.tags, ["Oak"]);
    assert.equal((await one("select sku from product_variants where product_id=$1", [product.id])).sku, "test-180");
    assert.equal((await one("select url from product_images where product_id=$1", [product.id])).url, photo.url);
    const doc = JSON.stringify({
      ...group().product,
      pending_images: [{ url: "https://example.org/a.jpg", position: 0 }],
    });
    const { source } = await one("select import_draft($1,$2) source", [vendor.id, doc]);
    await assert.rejects(one("select import_draft($1,$2)", [vendor.id, doc]), /Duplicate SKU/);
    await one(
      "update vendor_products set shopify_product_id='original',status='approved',stock=9 where id=$1",
      [source],
    );
    await one("update product_variants set stock=5,barcode='original' where product_id=$1", [source]);
    const copy = (factory, stock) =>
      one("select duplicate_product($1,$2,'Bench copy',$3,$4) id", [
        factory,
        source,
        stock,
        JSON.stringify([{ url: "https://example.org/copy.jpg", position: 0 }]),
      ]);
    await assert.rejects(copy(second.id, false), /Product unavailable/);
    for (const keep of [false, true]) {
      const { id } = await copy(vendor.id, keep);
      assert.deepEqual(
        await one("select status,stock,shopify_product_id,sku from vendor_products where id=$1", [id]),
        { status: "draft", stock: keep ? 9 : 0, shopify_product_id: null, sku: null },
      );
      const variants = (
        await db.query("select stock,price,sku,barcode from product_variants where product_id=$1", [id])
      ).rows;
      assert.equal(variants.length, 2);
      assert.ok(
        variants.every((v) => v.stock === (keep ? 5 : 0) && Number(v.price) === 22 && !v.sku && !v.barcode),
      );
      assert.equal(
        (await one("select url from product_images where product_id=$1", [id])).url,
        "https://example.org/copy.jpg",
      );
    }
    assert.equal((await one("select stock from vendor_products where id=$1", [source])).stock, 9);
    await db.exec("set role authenticated");
    await assert.rejects(one("select * from vendor_staff"), /permission denied/);
    await assert.rejects(one("select * from portal_announcements"), /permission denied/);
    await assert.rejects(one("select vendor_sales($1,30)", [vendor.id]), /permission denied/);
    await db.exec("reset role");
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
    const sales = async (factory) => (await one("select vendor_sales($1,30) report", [factory])).report;
    assert.deepEqual(await sales(vendor.id), []);
    assert.equal(Number((await one("select count(*) n from order_mail")).n), 1);
    const available = async () => (await one("select eligible from settlement_rows")).eligible;
    assert.equal(await available(), false);
    await apply("PAID", new Date(Date.now() - 13 * 86400000));
    assert.equal(await available(), false);
    await apply("PAID", new Date(Date.now() - 14 * 86400000));
    assert.equal(await available(), true);
    const [report] = await sales(vendor.id);
    assert.equal(report.lifetime, 90);
    assert.equal(report.available, 85.5);
    assert.equal(report.daily[0].orders, 1);
    assert.equal(report.top[0].units, 2);
    assert.deepEqual(await sales(second.id), []);
    const create = () => one("select create_payout($1,'GBP',$1,85.5) id", [vendor.id]);
    const b = await create();
    await assert.rejects(create());
    const pay = () => one("select finish_payout($1,$2,'bank-1')", [b.id, vendor.id]);
    await pay();
    await one("insert into vendors(id,company_name,email) values($1,'B','b@example.org')", [second.id]);
    async function adminSync(source, move, destination, snapshot) {
      const before =
        snapshot ??
        (
          await one(
            "select jsonb_object_agg(id::text,updated_at) state from vendor_orders where shopify_order_gid=$1",
            [source.id],
          )
        ).state ??
        {};
      const owners = new Map(
        (await db.query("select line_id,assigned from order_exceptions where gid=$1", [source.id])).rows.map(
          (r) => [r.line_id, r.assigned],
        ),
      );
      if (move) owners.set(move, destination.id);
      const payload = splitOrder(source, [vendor, { ...second, commission_rate: 10 }], owners);
      return one("select admin_apply_order($1,$2,$3,$4,$5)", [
        JSON.stringify(payload),
        JSON.stringify(before),
        vendor.id,
        move,
        destination?.id,
      ]);
    }
    await assert.rejects(adminSync(order, "a", second), /locked/);
    await assert.rejects(pay());
    await assert.rejects(create());
    await apply("REFUNDED", null, "0");
    assert.equal(Number((await one("select balance from settlement_rows")).balance), -85.5);
    const other = {
      ...order,
      id: "gid://shopify/Order/2",
      legacyResourceId: "2",
      lines: [
        { ...line, id: "x" },
        { ...line, id: "y" },
      ],
    };
    const mailCount = async () => Number((await one("select count(*) n from order_mail")).n);
    const prior = await mailCount();
    await adminSync(other);
    assert.equal(await mailCount(), prior);
    await assert.rejects(adminSync(other, "x", second, {}), /Order changed/);
    await adminSync(other, "x", second);
    const totals = async () =>
      (
        await db.query(
          "select vendor_subtotal::float amount, commission_amount::float fee from vendor_orders where shopify_order_id='2' order by fee",
        )
      ).rows;
    assert.deepEqual(await totals(), [
      { amount: 90, fee: 4.5 },
      { amount: 90, fee: 9 },
    ]);
    await adminSync(other, "y", second);
    await adminSync(other);
    assert.deepEqual(await totals(), [{ amount: 180, fee: 18 }]);
    assert.equal((await one("select count(*)::int n from order_assignment_log")).n, 2);
  } finally {
    await db.close();
  }
});
