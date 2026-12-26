import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("account header remains at the top and the mobile menu bar shares its colors", async () => {
  const css = await read("src/app/account-header.css");
  assert.match(css, /\.app \.top\.account-header\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/s);
  assert.match(css, /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, auto\) minmax\(0, 1fr\)/);
  assert.match(css, /\.app \.tm-bar\s*\{[^}]*var\(--account-header-bg/s);
  const menu = await read("src/app/demo.css");
  assert.match(menu, /\.tmenu\{display:block;position:fixed;left:0;right:0;bottom:0;/);
});

test("header uses session-aware logos and refreshes after a personal logo change", async () => {
  const shell = await read("src/app/Shell.tsx");
  const logo = await read("src/app/HeaderLogo.tsx");
  assert.match(shell, /memberships\.length === 0 && isFreelancer/);
  assert.match(shell, /--account-header-bg/);
  assert.match(logo, /\/api\/account-favicon/);
  assert.match(logo, /mavs-favicon-refresh/);
});
