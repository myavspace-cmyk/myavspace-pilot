import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { BrandLogo } from "../../src/app/Brand.tsx";

test("navigation logo tiles have no background in either theme", () => {
  const css = readFileSync(new URL("../../src/app/platform-logo.css", import.meta.url), "utf8");
  assert.match(css, /\.platform-logo-tile\s*\{[^}]*background:\s*transparent\s*;/);
  assert.doesNotMatch(css, /\.platform-logo-dark\s*\{[^}]*background\s*:/);
});

const platform = { kind: "platform", orgId: null, name: "MyAVSpace", slogan: null, logoUrl: null, primary: null, reason: "" };
const markup = (props = {}) => renderToStaticMarkup(React.createElement(BrandLogo, {
  brand: platform, where: "side", showPlatformLogo: true, ...props,
}));

test("side and drawer always render a dark logo, including without a saved dark upload", () => {
  for (const where of ["side", "drawer"]) {
    const html = markup({ where, platformLogoUrl: "/api/platform-logo?kind=sidebar&v=1" });
    assert.match(html, /platform-logo-light/);
    assert.match(html, /platform-logo-dark/);
    assert.match(html, /src="\/brand\/logo-watermark-white.png"/);
  }
});

test("saved dark logo takes precedence and company branding stays unchanged", () => {
  const html = markup({ platformLogoDarkUrl: "/api/platform-logo?kind=sidebar_dark&v=2" });
  assert.match(html, /src="\/api\/platform-logo\?kind=sidebar_dark&amp;v=2"/);
  const company = markup({ showPlatformLogo: false, brand: { ...platform, kind: "company", name: "Example", logoUrl: "/company.png" } });
  assert.match(company, /Example/);
  assert.doesNotMatch(company, /platform-logo-dark/);
});

const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
  .find(p => p && existsSync(p) && spawnSync(p, ["--version"], { timeout: 5000 }).status === 0);
test("dark and light logo visibility follows explicit and system themes", { skip: !chrome && "Chrome unavailable" }, async () => {
  const css = ["demo.css", "globals.css", "tokens.css", "platform-logo.css", "account-header.css"]
    .map(f => readFileSync(new URL("../../src/app/" + f, import.meta.url), "utf8")).join("\n");
  const white = "data:image/png;base64," + readFileSync(new URL("../../public/brand/logo-watermark-white.png", import.meta.url)).toString("base64");
  const dark = "data:image/png;base64," + readFileSync(new URL("../../public/brand/logo-watermark-dark.png", import.meta.url)).toString("base64");
  const browser = await chromium.launch({ executablePath: chrome, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    for (const where of ["side", "drawer"]) {
      await page.setViewportSize(where === "drawer" ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      for (const [theme, system, expected] of [["dark", "light", "dark"], ["light", "dark", "light"], ["", "dark", "dark"], ["", "light", "light"]]) {
        await page.emulateMedia({ colorScheme: system });
        const html = markup({ where, platformLogoUrl: dark }).replaceAll("/brand/logo-watermark-white.png", white);
        await page.setContent(`<html ${theme ? `data-app-theme="${theme}"` : ""}><head><style>${css}</style></head><body><aside class="${where === "drawer" ? "drawer open" : "side"}">${html}</aside></body></html>`);
        assert.equal(await page.locator(".platform-logo-dark").isVisible(), expected === "dark");
        assert.equal(await page.locator(".platform-logo-light").isVisible(), expected === "light");
        const visibleTile = page.locator(`.platform-logo-${expected}`);
        assert.equal(await visibleTile.evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
        assert.equal(await page.locator(".platform-logo-dark img").evaluate(async img => { await img.decode(); return img.naturalWidth > 0; }), true);
      }
    }
  } finally { await browser.close(); }
});
