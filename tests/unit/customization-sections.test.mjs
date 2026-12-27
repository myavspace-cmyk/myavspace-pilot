import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CustomizationEditor from "../../src/app/admin/customization/CustomizationEditor.tsx";
import { DEFAULT_UI } from "../../src/lib/ui-customization.ts";

test("header and menu settings have independently expandable sections", () => {
  const html = renderToStaticMarkup(createElement(CustomizationEditor, {
    initial: DEFAULT_UI, version: 1, action: () => {},
  }));
  for (const title of ["Header", "Side menu", "Bottom menu"]) {
    assert.match(html, new RegExp(`<details[^>]*><summary><h2>${title}</h2></summary>`));
  }
  for (const field of ["Header height", "Header logo height", "Sidebar logo height", "Bottom bar height"])
    assert.ok(html.includes(field), field);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.ok(html.includes("Save customization"));
});

test("collapsed sections reveal invalid fields and have keyboard focus styling", async () => {
  const source = await readFile("src/app/admin/customization/CustomizationEditor.tsx", "utf8");
  const css = await readFile("src/app/admin/customization/customization.css", "utf8");
  assert.match(source, /onInvalidCapture=\{revealInvalidSection\}/);
  assert.match(source, /parent\.open = true/);
  assert.match(css, /summary:focus-visible/);
  assert.match(css, /\[open\] > summary::after/);
});
