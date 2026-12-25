import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let render, HelpOptions;
try {
  ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  ({ default: HelpOptions } = await import("../../src/app/HelpOptions.tsx"));
} catch (error) { if (process.env.CI) throw error; }
const skip = !render || !HelpOptions ? "React or TypeScript unavailable" : false;

test("help options explain and link to each workflow", { skip }, () => {
  const html = render(HelpOptions({ suggestionsOn: true }));
  for (const value of ["#help-guides", "/support", "/suggest", "FAQs", "replies", "vote on ideas"]) assert.ok(html.includes(value), value);
});
test("suggestions stay hidden when disabled", { skip }, () => {
  const html = render(HelpOptions({ suggestionsOn: false }));
  assert.ok(html.includes("/support"));
  assert.ok(!html.includes('href="/suggest"'));
});
test("desktop and mobile share one help navigation entry", () => {
  const shell = readFileSync("src/app/Shell.tsx", "utf8");
  assert.match(shell, /\["\/help", "Help & support",/);
  assert.doesNotMatch(shell, /\["\/(support|suggest)", "/);
  assert.match(shell, /<MobileMenu active=\{navActive\}/);
});
