export type MediaPhoto = { status: string; createdAt: string; image?: { url: string } | null };

export function matchPhoto(path: string, vendor: string, media: MediaPhoto[], cutoff: number) {
  const parts = path.split("/");
  const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
  if (parts.length !== 3 || parts[0] !== vendor ||
      !new RegExp(`^(pending|${uuid})$`, "i").test(parts[1]) ||
      !new RegExp(`^${uuid}(-ai-generated)?[.](jpe?g|png|webp)$`, "i").test(parts[2])) return;
  const matches = media.filter(m => m.image && new URL(m.image.url).pathname.endsWith("/" + parts[2]));
  if (matches.length !== 1) return;
  const photo = matches[0];
  if (photo.status !== "READY" || !(Date.parse(photo.createdAt) <= cutoff)) return;
  const url = new URL(photo.image!.url);
  if (url.origin === "https://cdn.shopify.com" && !url.username && !url.password) return url.href;
}
