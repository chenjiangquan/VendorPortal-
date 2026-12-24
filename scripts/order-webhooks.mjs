// Run once after deploying the endpoint. Read-only unless --install is provided.
import { createClient } from "@supabase/supabase-js";
const env = process.env;
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const { data } = await db
  .from("app_settings")
  .select("value")
  .eq("key", "shopify_access_token")
  .single()
  .throwOnError();
const { shop, access_token } = data.value;
if (!/^[a-z0-9-]+\.myshopify\.com$/.test(shop)) throw Error("Invalid shop");
const uri = "https://vendors.directsourcehome.com/api/shopify/orders";
async function gql(query, variables) {
  const res = await fetch(
    "https://" + shop + "/admin/api/" + (env.SHOPIFY_API_VERSION || "2026-04") + "/graphql.json",
    {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": access_token },
      body: JSON.stringify({ query, variables }),
    },
  );
  const json = await res.json();
  if (!res.ok || json.errors) throw Error(JSON.stringify(json.errors || res.status));
  return json.data;
}
const {
  shop: store,
  currentAppInstallation,
  webhookSubscriptions,
} = await gql(
  "{shop{primaryDomain{host}} currentAppInstallation {accessScopes{handle}} webhookSubscriptions(first:250){nodes{topic uri} pageInfo{hasNextPage}}}",
);
if (store.primaryDomain.host !== "directsourcehome.com") throw Error("Wrong store");
if (webhookSubscriptions.pageInfo.hasNextPage) throw Error("More than 250 subscriptions. Check manually.");
console.log(
  "Granted scopes:",
  currentAppInstallation.accessScopes.map((x) => x.handle),
);
for (const topic of [
  "ORDERS_CREATE",
  "ORDERS_UPDATED",
  "ORDERS_PAID",
  "ORDERS_CANCELLED",
  "REFUNDS_CREATE",
  "FULFILLMENTS_CREATE",
  "FULFILLMENTS_UPDATE",
]) {
  if (webhookSubscriptions.nodes.some((w) => w.topic === topic && w.uri === uri)) {
    console.log(topic, "active");
    continue;
  }
  if (!process.argv.includes("--install")) {
    console.log(topic, "missing");
    continue;
  }
  const { webhookSubscriptionCreate: r } = await gql(
    `mutation Register($topic:WebhookSubscriptionTopic!,$hook:WebhookSubscriptionInput!){
  webhookSubscriptionCreate(topic:$topic,webhookSubscription:$hook){webhookSubscription{id} userErrors{message}}}`,
    { topic, hook: { uri, format: "JSON" } },
  );
  if (r.userErrors.length) throw Error(JSON.stringify(r.userErrors));
  console.log(topic, "installed");
}
