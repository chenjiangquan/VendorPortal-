export type ProductCategory = {
  id: string;
  name: string;
  fullName: string;
  shopifyTaxonomyId?: string;
  children?: ProductCategory[];
};

type RawProductCategory = Omit<ProductCategory, "fullName" | "children"> & { children?: RawProductCategory[] };

const furnitureChildren: RawProductCategory[] = [
  { id: "baby-toddler-furniture", name: "Baby & Toddler Furniture" },
  { id: "furniture-sets", name: "Furniture Sets" },
  { id: "futons", name: "Futons" },
  { id: "office-furniture", name: "Office Furniture", children: [
    { id: "desks", name: "Desks" },
    { id: "office-chairs", name: "Office Chairs" },
    { id: "filing-cabinets", name: "Filing Cabinets" }
  ] },
  { id: "office-furniture-accessories", name: "Office Furniture Accessories" },
  { id: "ottomans", name: "Ottomans" },
  { id: "outdoor-furniture", name: "Outdoor Furniture", children: [
    { id: "outdoor-chairs", name: "Outdoor Chairs" },
    { id: "outdoor-tables", name: "Outdoor Tables" },
    { id: "outdoor-sofas", name: "Outdoor Sofas" },
    { id: "patio-furniture-sets", name: "Patio Furniture Sets" }
  ] },
  { id: "outdoor-furniture-accessories", name: "Outdoor Furniture Accessories" },
  { id: "living-room-furniture", name: "Living Room Furniture", children: [
    { id: "sofas", name: "Sofas" },
    { id: "sofa-beds", name: "Sofa Beds" },
    { id: "armchairs", name: "Armchairs" },
    { id: "coffee-tables", name: "Coffee Tables" },
    { id: "tv-stands", name: "TV Stands" },
    { id: "side-tables", name: "Side Tables" }
  ] },
  { id: "bedroom-furniture", name: "Bedroom Furniture", children: [
    { id: "beds", name: "Beds" },
    { id: "bed-frames", name: "Bed Frames" },
    { id: "wardrobes", name: "Wardrobes" },
    { id: "dressers", name: "Dressers" },
    { id: "bedside-tables", name: "Bedside Tables" }
  ] },
  { id: "dining-room-furniture", name: "Dining Room Furniture", children: [
    { id: "dining-tables", name: "Dining Tables" },
    { id: "dining-chairs", name: "Dining Chairs" },
    { id: "bar-stools", name: "Bar Stools" },
    { id: "sideboards", name: "Sideboards" }
  ] },
  { id: "storage-furniture", name: "Storage Furniture", children: [
    { id: "shoe-cabinets", name: "Shoe Cabinets" },
    { id: "bookcases", name: "Bookcases" },
    { id: "cabinets", name: "Cabinets" },
    { id: "shelving-units", name: "Shelving Units" }
  ] }
];

export const shopifyFurnitureCategories: ProductCategory[] = withFullNames([
  { id: "furniture", name: "Furniture", children: furnitureChildren },
  { id: "lighting", name: "Lighting" },
  { id: "rugs", name: "Rugs" }
]);

export function flattenCategories(categories: ProductCategory[] = shopifyFurnitureCategories): ProductCategory[] {
  return categories.flatMap((category) => [category, ...flattenCategories(category.children ?? [])]);
}

function withFullNames(categories: RawProductCategory[], parent = ""): ProductCategory[] {
  return categories.map((category) => {
    const fullName = parent ? `${parent} > ${category.name}` : category.name;
    return {
      ...category,
      fullName,
      children: category.children ? withFullNames(category.children, fullName) : undefined
    };
  });
}

const categories = flattenCategories();
const aliases: [RegExp, string][] = [
  [/\b(?:garden|patio|outdoor) (?:furniture|dining|sofa) sets?\b|户外套装/, "patio-furniture-sets"],
  [/\bdining (?:table (?:and chairs? )?)?sets?\b|餐桌椅套装/, "furniture-sets"],
  [/\b(?:sofa beds?|sleeper sofas?)\b|沙发床/, "sofa-beds"],
  [/\b(?:outdoor|garden|patio) (?:dining )?tables?\b|户外餐?桌/, "outdoor-tables"],
  [/\b(?:outdoor|garden|patio) (?:dining )?chairs?\b|户外餐?椅/, "outdoor-chairs"],
  [/\b(?:outdoor|garden|patio) sofas?\b|户外沙发/, "outdoor-sofas"],
  [/\b(?:floor|table|wall|desk|bedside|pendant) (?:lamps?|lights?)\b|\blamps?\b|灯具|台灯|吊灯|落地灯/, "lighting"],
  [/\b(?:tv|media) units?\b|电视柜/, "tv-stands"],
  [/\bdesk chairs?\b|办公椅/, "office-chairs"],
  [/\b(?:accent|lounge) chairs?\b|扶手椅/, "armchairs"],
  [/\bbar stools?\b|吧椅/, "bar-stools"],
  [/书桌|办公桌/, "desks"], [/鞋柜/, "shoe-cabinets"], [/书柜/, "bookcases"],
  [/餐边柜/, "sideboards"], [/梳妆柜/, "dressers"],
  [/\bend tables?\b|边桌/, "side-tables"],
  [/\bnightstands?\b|床头柜/, "bedside-tables"],
  [/\bdining tables?\b|餐桌/, "dining-tables"],
  [/\bdining chairs?\b|餐椅/, "dining-chairs"],
  [/茶几/, "coffee-tables"], [/衣柜/, "wardrobes"], [/地毯/, "rugs"],
  [/沙发/, "sofas"], [/床架/, "bed-frames"], [/双人床|单人床|软包床/, "beds"], [/储物柜/, "cabinets"]
];

// Prefer specific leaves (Sofa Bed, Filing Cabinet) over their generic nouns.
const leaves = categories.filter(item => !item.children).sort((a, b) => b.name.length - a.name.length);
export function inferCategory(title: string) {
  const text = title.toLowerCase().replace(/[-_\s]+/g, " ");
  if (/\b(?:covers?|slipcovers?|replacement parts?)\b|沙发套/.test(text)) return;
  const alias = aliases.find(([pattern]) => pattern.test(text));
  if (alias) return categories.find(item => item.id === alias[1]);
  return leaves.find(item => new RegExp("\\b" + item.name.replace(/s$/, "s?") + "\\b", "i").test(text));
}

export function categorySelection(item: ProductCategory) {
  return { category: item.fullName, category_id: item.id, shopify_category_id: item.shopifyTaxonomyId ?? "" };
}
