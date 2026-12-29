import test from "node:test";
import assert from "node:assert/strict";
import { matchPhoto } from "../lib/shopify-photo-match.ts";
import { removeUnusedPhotos } from "../lib/remove-unused-photos.ts";
import { syncGallery } from "../lib/product-media.ts";

const name = crypto.randomUUID() + ".jpg";
const path = "owner/pending/" + name;
const url = "https://cdn.shopify.com/products/" + name + "?v=1";
const photo = { status: "READY", createdAt: new Date(0).toISOString(), image: { url } };

test("replace only after CDN verification and ordering; retry reuses the uploaded image", async t => {
  const original = {id:"old",url:url.replace(".jpg",".jpeg")};
  const added = {id:"new",url:"https://storage.example/" + crypto.randomUUID() + ".jpg",storage_path:"pending/test"};
  const cdn = added.url.replace("storage.example","cdn.shopify.com");
  let nodes = [{...photo,id:"old"}, {...photo,id:"unmanaged",image:{url:"https://cdn.shopify.com/other.jpg"}}];
  let readable = false, reorderFails = true, uploads = 0, detached = 0;
  t.mock.method(globalThis,"fetch",async () => new Response(null,{
    status:readable ? 200 : 404, headers:{"content-type":"image/jpeg"}
  }));
  async function graph(query, variables) {
    if (query.includes("media(first:")) return {product:{media:{nodes:[...nodes],pageInfo:{hasNextPage:false}}}};
    if (query.includes("productUpdate")) {
      uploads++;
      nodes.push({...photo,id:"new",image:{url:cdn}});
      return {productUpdate:{userErrors:[]}};
    }
    if (query.includes("productReorderMedia")) {
      if (reorderFails) throw Error("ordering failed");
      nodes.unshift(nodes.pop());
      return {productReorderMedia:{userErrors:[]}};
    }
    assert.equal(nodes[0].id,"new");
    assert.deepEqual(variables.files,[{id:"old",referencesToRemove:["product"]}]);
    detached++;
    nodes = nodes.filter(n=>n.id!=="old");
    return {fileUpdate:{userErrors:[]}};
  }
  const run = () => syncGallery(graph,"product",[original],[added]);
  await assert.rejects(run(),/CDN/);
  readable = true;
  await assert.rejects(run(),/ordering failed/);
  assert.equal(detached,0);
  reorderFails = false;
  assert.deepEqual(await run(),[cdn]);
  await run();
  assert.equal(uploads,1);
  assert.equal(detached,1);
  assert.deepEqual(nodes.map(n=>n.id),["new","unmanaged"]);
  await assert.rejects(syncGallery(graph,"product",[added],[]),/at least one/);
});

test("requires a unique ready, mature Shopify image for this vendor regardless of order", () => {
  const match = media => matchPhoto(path, "owner", media, 1000);
  assert.equal(match([{}, photo]), url);
  assert.equal(matchPhoto(path, "another", [photo], 1000), undefined);
  for (const invalid of [[], [photo, photo], [{ ...photo, status: "PROCESSING" }],
    [{ ...photo, createdAt: new Date(2000).toISOString() }],
    [{ ...photo, image: { url: url.replace("cdn.shopify.com", "example.com") } }]]) {
    assert.equal(match(invalid), undefined);
  }
});

test("preserves files referenced by other products, autosaves and pending requests", async () => {
  const removed = [];
  const refs = {
    product_images: [{ id: "migrated", storage_path: path }, { id: "other", storage_path: "shared" }],
    product_autosaves: [{ product_images: [{ storage_path: "unfinished" }] }],
    product_change_requests: [{ proposed_data: { url: "https://example.com/edit" } }]
  };
  const db = {
    from(table) {
      return { select() { return this; }, eq() { return this; }, order() { return this; },
        range() { return { data: refs[table] }; } };
    },
    storage: { from: () => ({ remove: files => { removed.push(...files); return {}; } }) }
  };
  await removeUnusedPhotos(db, "owner", new Set([path, "shared", "unfinished", "edit"]), ["migrated"]);
  assert.deepEqual(removed, [path]);
});
