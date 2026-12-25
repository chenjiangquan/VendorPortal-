import test from "node:test";
import assert from "node:assert/strict";
import { matchPhoto } from "../lib/shopify-photo-match.ts";
import { removeUnusedPhotos } from "../lib/remove-unused-photos.ts";

const name = crypto.randomUUID() + ".jpg";
const path = "owner/pending/" + name;
const url = "https://cdn.shopify.com/products/" + name + "?v=1";
const photo = { status: "READY", createdAt: new Date(0).toISOString(), image: { url } };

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
