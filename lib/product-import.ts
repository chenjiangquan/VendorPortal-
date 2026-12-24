export const headers = [
  "Group ID",
  "Title",
  "Category",
  "SKU",
  "Colour",
  "Size",
  "Material",
  "Assembly",
  "Price",
  "Compare at",
  "Stock",
  "Weight",
  "Overview",
  ...Array.from({ length: 12 }, (_, i) => "Image " + (i + 1)),
];
export const productExample = [
  "EXAMPLE", "Linen Sofa", "Sofas", "SOFA-180-BEIGE", "Beige", "180cm", "Linen", "Partial Assembly",
  "499", "599", "10", "45kg", "Soft linen upholstery | Solid wood frame | Removable cushions",
  "https://example.com/sofa/01.jpg", "https://example.com/sofa/02.jpg",
];

export function parseProducts(sheet: string[][], files: string[], existing: string[]) {
  const [columns, ...rows] = sheet;
  if (!columns || headers.some((h, i) => columns[i] !== h)) throw Error("Use the DSH template");
  const groups = new Map<string, number[]>(),
    counts = new Map<string, number>();
  let productRows = 0;
  for (const sku of existing) counts.set(sku.trim().toLowerCase(), 1);
  rows.forEach((r, i) => {
    if (!r.some(Boolean)) return;
    // Match the example itself, not its position, so sorting and deleting it are safe.
    if (productExample.every((value, j) => r[j] === value) && !r.slice(productExample.length).some(Boolean))
      return;
    if (++productRows > 1000) throw Error("Maximum 1,000 product rows");
    const key = r[0] || "#" + (i + 2),
      sku = r[3].toLowerCase();
    counts.set(sku, (counts.get(sku) || 0) + 1);
    groups.set(key, [...(groups.get(key) || []), i]);
  });
  return Array.from(groups, ([group, indexes]) => {
    const first = rows[indexes[0]],
      errors: string[] = [];
    const options = [4, 5]
      .map((i) => ({ name: headers[i], values: [...new Set(indexes.map((n) => rows[n][i]))] }))
      .filter((o) => o.values.length > 1);
    const multi = indexes.length > 1;
    const combos = new Set<string>(),
      links = new Set<string>();
    const variants = indexes.map((i) => {
      const r = rows[i];
      const fail = (why: string) => errors.push(i + 2 + ": " + why);
      for (const j of [0, 1, 2, 3, 4, 6, 7, 8, 10, 12]) if (!r[j]) fail(headers[j]);
      if (r[1].length < 3) fail("Title");
      if ([1, 2, 6, 7, 11, 12].some((j) => r[j] !== first[j])) fail("Inconsistent group details");
      if ((counts.get(r[3].toLowerCase()) || 0) > 1) fail("Duplicate SKU");
      if (!/^\d+(\.\d{1,2})?$/.test(r[8]) || +r[8] <= 0) fail("Price");
      if (r[9] && (!/^\d+(\.\d{1,2})?$/.test(r[9]) || +r[9] <= +r[8])) fail("Compare at");
      if (!/^\d+$/.test(r[10]) || +r[10] > 2147483647) fail("Stock");
      const combo = JSON.stringify([r[4], r[5]]).toLowerCase();
      if (combos.has(combo)) fail("Duplicate variant");
      combos.add(combo);
      for (const url of r.slice(13).filter(Boolean)) {
        if (!URL.canParse(url) || new URL(url).protocol !== "https:") fail("Image URL");
        else links.add(url);
      }
      const vals = options.map((o) => r[headers.indexOf(o.name)]);
      if (vals.some((v) => !v)) fail("Missing option");
      return {
        sku: r[3],
        price: +r[8],
        compare_at_price: r[9] ? +r[9] : null,
        stock: +r[10],
        option1_name: options[0]?.name,
        option1_value: vals[0],
        option2_name: options[1]?.name,
        option2_value: vals[1],
      };
    });
    const paths = files
      .filter(
        (path) =>
          path.split("/").at(-2) === group && /\.(png|jpe?g|webp)$/i.test(path) && !path.includes("__MACOSX"),
      )
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    if ((!paths.length && !links.size) || paths.length + links.size > 12)
      errors.push(indexes[0] + 2 + ": 1–12 images");
    const colour = [...new Set(indexes.map((i) => rows[i][4]))].join(", ");
    const product = {
      title: first[1],
      category: first[2],
      weight: first[11],
      material: first[6],
      colour,
      has_variants: multi,
      options,
      variants: multi ? variants : [],
      sku: multi ? null : first[3],
      price: multi ? null : +first[8],
      compare_at_price: multi ? null : variants[0].compare_at_price,
      stock: variants.reduce((n, v) => n + v.stock, 0),
      description_data: {
        overview: first[12]
          .split(/\n|\|/)
          .map((x) => x.trim())
          .filter(Boolean),
        details: ["Colour", "Material", "Assembly"].map((label, i) => ({
          label,
          id: label.toLowerCase(),
          value: [colour, first[6], first[7]][i],
          locked: true,
        })),
      },
    };
    return { group, product, paths, urls: [...links], errors, count: indexes.length, saved: "" };
  });
}
