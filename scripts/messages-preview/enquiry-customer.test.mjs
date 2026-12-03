import assert from "node:assert/strict";
import { test } from "node:test";
import { syncBuyerCustomer } from "../../lib/enquiry-customer.ts";

const email = "buyer@example.test", tag = "Factory Enquiry", id = "gid://shopify/Customer/1";
const found = tags => ({customerByIdentifier:{id,tags}});
const missing = {customerByIdentifier:null}, added = {tagsAdd:{node:{id},userErrors:[]}};
function fixture(...responses) {
  const calls = [];
  return {calls, run: (event = "enquiry") => syncBuyerCustomer(email, event, async (query, vars) => {
    assert.doesNotMatch(query, /marketing|customerUpdate|customerSet/i);
    calls.push(vars);
    assert.ok(responses.length);
    return responses.shift();
  })};
}
test("verified login creates with email only, repeat login only reads, first enquiry only adds tag", async () => {
  const f = fixture(missing, {customerCreate:{customer:{id},userErrors:[]}}, found([]), found([]), added);
  await f.run("login");
  await f.run("login");
  await f.run("enquiry");
  assert.deepEqual(f.calls,[{email},{input:{email}},{email},{email},{id,tags:[tag]}]);
});
test("login never mutates an existing customer, including after a concurrent create", async () => {
  const f = fixture(found(["VIP",tag]), missing,{customerCreate:{customer:null,userErrors:[{field:["email"]}]}},found(["VIP"]));
  await f.run("login");
  await f.run("login");
  assert.deepEqual(f.calls,[{email},{email},{input:{email}},{email}]);
});
test("new enquiry creates a customer using only verified email and the source tag", async () => {
  const f = fixture(missing, {customerCreate:{customer:{id},userErrors:[]}});
  await f.run();
  assert.deepEqual(f.calls,[{email},{input:{email,tags:[tag]}}]);
});
test("existing customer gets an additive tag, without replacing tags or subscriptions", async () => {
  const f = fixture(found(["VIP"]), added);
  await f.run();
  assert.deepEqual(f.calls,[{email},{id,tags:[tag]}]);
  const repeat = fixture(found(["VIP",tag]));
  await repeat.run();
  assert.deepEqual(repeat.calls,[{email}]);
});
test("concurrent creation resolves to the existing customer; a failed write is retryable", async () => {
  const f = fixture(missing,{customerCreate:{customer:null,userErrors:[{field:["email"]}]}},found([]),added);
  await f.run();
  assert.deepEqual(f.calls.at(-1),{id,tags:[tag]});
  await assert.rejects(fixture(found([]),{tagsAdd:{node:null,userErrors:[{}]}}).run());
});
