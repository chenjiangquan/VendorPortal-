import type { shopifyGraphQL } from "./shopify";

type Graph = typeof shopifyGraphQL;
export type Photo = {
  id: string;
  url: string;
  storage_path: string | null;
  alt_text: string;
  position: number;
};
type Media = { id: string; status: string; image?: { url: string } | null; __typename: string };
type Result = { userErrors: { message: string }[] };

function check(result: Result) {
  if (result.userErrors.length) throw Error(result.userErrors.map((e) => e.message).join("; "));
}

function key(url: string) {
  const path = new URL(url).pathname;
  const name = path.split("/").pop()!;
  // Shopify may change .jpeg to .jpg. Only match across origins for upload UUIDs.
  return /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.(jpe?g|png|webp)$/i.test(name)
    ? name.split(".")[0]
    : path;
}

async function gallery(graph: Graph, id: string) {
  const { product } = await graph<{
    product: { media: { nodes: Media[]; pageInfo: { hasNextPage: boolean } } };
  }>(
    `query($id:ID!){product(id:$id){media(first:250){nodes{__typename id status ... on MediaImage{image{url}}} pageInfo{hasNextPage}}}}`,
    { id },
  );
  if (!product || product.media.pageInfo.hasNextPage) throw Error("Cannot verify full product gallery");
  return product.media.nodes;
}

function find(nodes: Media[], photo: Photo) {
  const matches = nodes.filter((n) => n.image && key(n.image.url) === key(photo.url));
  if (matches.length > 1) throw Error("Ambiguous image match");
  return matches[0];
}

async function waitFor(graph: Graph, id: string, ready: (nodes: Media[]) => boolean) {
  for (let i = 0; i < 7; i++) {
    const nodes = await gallery(graph, id);
    if (ready(nodes)) return nodes;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw Error("Image processing or ordering not confirmed");
}

export async function syncGallery(graph: Graph, id: string, before: Photo[], wanted: Photo[]) {
  if (!wanted.length || new Set(wanted.map((p) => key(p.url))).size !== wanted.length)
    throw Error("Expected at least one image and no duplicate images");
  const initial = await gallery(graph, id);
  if (initial.some((n) => n.__typename === "MediaImage" && (!n.image || n.status !== "READY")))
    throw Error("Unresolved Shopify image; check media before retrying");
  const missing = wanted.filter((p) => !find(initial, p));
  if (missing.some((p) => before.some((old) => old.id === p.id)))
    throw Error("Previously linked image missing from Shopify; check the gallery before retrying");
  if (missing.some((p) => !p.storage_path) || initial.length + missing.length > 250)
    throw Error("Missing source image or insufficient gallery capacity");
  if (missing.length) {
    const { productUpdate } = await graph<{ productUpdate: Result }>(
      `mutation($product:ProductUpdateInput!, $media:[CreateMediaInput!]!){
        productUpdate(product:$product,media:$media){userErrors{message}}}`,
      {
        product: { id },
        media: missing.map((p) => ({ mediaContentType: "IMAGE", originalSource: p.url, alt: p.alt_text })),
      },
    );
    check(productUpdate);
  }
  const nodes = missing.length
    ? await waitFor(graph, id, (list) => wanted.every((p) => find(list, p)?.status === "READY"))
    : initial;
  const desired = wanted.map((p) => find(nodes, p)!);
  const urls = desired.map((n) => n.image!.url);
  for (let i = 0; i < urls.length; i += 6) {
    await Promise.all(
      urls.slice(i, i + 6).map(async (url) => {
        if (new URL(url).origin !== "https://cdn.shopify.com") throw Error("Unexpected image host");
        const response = await fetch(url, {
          method: "HEAD",
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (
          !response.ok ||
          !response.headers.get("content-type")?.startsWith("image/") ||
          response.headers.get("content-length") === "0"
        )
          throw Error("Cannot verify Shopify CDN image");
      }),
    );
  }
  const ordered = (list: Media[]) =>
    desired.every((n, i) => list[i]?.id === n.id && list[i].status === "READY");
  if (!ordered(nodes)) {
    const { productReorderMedia } = await graph<{ productReorderMedia: Result }>(
      `mutation($id:ID!, $moves:[MoveInput!]!){
        productReorderMedia(id:$id,moves:$moves){userErrors:mediaUserErrors{message}}}`,
      { id, moves: desired.map((n, i) => ({ id: n.id, newPosition: String(i) })) },
    );
    check(productReorderMedia);
  }
  // Only detach previously managed images. Never delete a shared Shopify file.
  const current = await waitFor(graph, id, ordered);
  const obsolete = before
    .map((p) => find(initial, p))
    .filter((n) => n && current.some((m) => m.id === n.id) && !desired.some((m) => m.id === n.id))
    .map((n) => n!.id);
  if (obsolete.length) {
    const { fileUpdate } = await graph<{ fileUpdate: Result }>(
      `mutation($files:[FileUpdateInput!]!){fileUpdate(files:$files){userErrors{message}}}`,
      { files: obsolete.map((file) => ({ id: file, referencesToRemove: [id] })) },
    );
    check(fileUpdate);
    await waitFor(graph, id, (list) => ordered(list) && !list.some((n) => obsolete.includes(n.id)));
  }
  return urls;
}
