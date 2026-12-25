import test from "node:test";
import assert from "node:assert/strict";
import { inferCategory, categorySelection } from "../lib/shopify-categories.ts";
import { categoryFields, activeDetails } from "../lib/category-details.ts";
import { buildDescriptionHtml } from "../lib/product-description.ts";

test("title suggestions select specific categories with optional details", () => {
  for (const [title, id] of Object.entries({
    "Modern sofa-bed": "sofa-beds",
    "Oak Outdoor Dining Table": "outdoor-tables",
    "Extending DINING TABLE": "dining-tables",
    "Desk Chair": "office-chairs",
    "Grey bedside table": "bedside-tables",
    "Oak filing cabinet": "filing-cabinets",
    "双人沙发床": "sofa-beds",
    "复古餐椅": "dining-chairs",
    "Wool rugs": "rugs",
    "Table Lamp": "lighting"
  })) {
    assert.equal(categorySelection(inferCategory(title)).category_id, id);
    assert.ok(categoryFields[id].length);
  }
  for (const title of ["", "Oak", "Sofa cover"]) assert.equal(inferCategory(title), undefined);
});

test("switching categories preserves other inputs but excludes them from Shopify", () => {
  const rows = [
    { id: "spec:sofas:Seat Depth", label: "Seat Depth", value: "60 cm" },
    { id: "spec:dining-tables:Extendable", label: "Extendable", value: "No" }
  ];
  const html = buildDescriptionHtml({ details: activeDetails(rows, "dining-tables") });
  assert.match(html, /Extendable<\/th><td>No/);
  assert.doesNotMatch(html, /Seat Depth/);
  assert.deepEqual(activeDetails(rows, "sofas"), [rows[0]]);
});
