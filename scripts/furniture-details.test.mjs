import assert from "node:assert/strict";
import test from "node:test";
import { buildDescriptionHtml, editorDetails, furnitureIssue, sizeImageText } from "../lib/product-description.ts";

test("Dimensions require all three positive measurements or the image reference", () => {
  const details = editorDetails([]);
  for (const value of ["", "W180 × D × H85 cm", "W0 × D90 × H85 cm"]) {
    details[0].value = value;
    assert.ok(furnitureIssue(details));
  }
  details[0].value = sizeImageText;
  assert.equal(furnitureIssue(details), undefined);
  const html = buildDescriptionHtml({ details });
  assert.ok(html.includes(sizeImageText));
  assert.doesNotMatch(html, /Product Weight|Care Instructions/);
});

test("Shopify details include measurements, weight, care and existing custom details", () => {
  const details = editorDetails([{ id: "custom", label: "Dimensions", value: "W180 × D90 × H85 cm" }]);
  assert.deepEqual(editorDetails(details), details);
  details[1].value = "0 kg";
  assert.ok(furnitureIssue(details));
  details[1].value = "24.5 kg";
  details[2].value = "Vacuum regularly; Avoid direct sunlight";
  details.push({ id: "finish", label: "Finish", value: "Oak & brass" });
  assert.equal(furnitureIssue(details), undefined);
  const html = buildDescriptionHtml({ details });
  for (const text of ["W180 × D90 × H85 cm", "24.5 kg", details[2].value, "Oak &amp; brass"]) {
    assert.ok(html.includes(text));
  }
});
