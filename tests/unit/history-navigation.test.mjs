import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("history is reached from the dashboard, not the desktop or mobile menu", () => {
  const shell = readFileSync("src/app/Shell.tsx", "utf8");
  const calendar = readFileSync("src/app/DashboardSchedule.tsx", "utf8");
  const home = readFileSync("src/app/page.tsx", "utf8");
  assert.doesNotMatch(shell, /\["\/history",/);
  assert.match(shell, /active === "\/history" \? "\/"/);
  assert.match(shell, /rest=\{(?:wsMenu \? [^}]+\) : )?sideItems\.filter\(\(t\) => !isPlatformSub\(t\[0\]\)\)\.map/);
  assert.match(calendar, /<Link href="\/history"/);
  assert.match(home, /const dashboard = <DashboardSchedule/);
});
