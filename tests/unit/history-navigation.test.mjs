import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("history is reached from the dashboard, not the desktop or mobile menu", () => {
  const shell = readFileSync("src/app/Shell.tsx", "utf8");
  const home = readFileSync("src/app/page.tsx", "utf8");
  assert.doesNotMatch(shell, /\["\/history",/);
  assert.match(shell, /active === "\/history" \? "\/"/);
  assert.match(shell, /rest=\{(?:wsMenu \? [^}]+\) : )?sideItems\.filter\(\(t\) => !isPlatformSub\(t\[0\]\)\)\.map/);
  // The large calendar has its own page, /calendar (owner, 2026-12-31): every dashboard links to History itself.
  assert.match(home, /href="\/history"/);
  for (const f of ["FreelancerHome", "PlannerHome", "ProductionHome", "CrewDeskHome"]) assert.match(readFileSync(`src/app/${f}.tsx`, "utf8"), /href="\/history"/, f);
  assert.doesNotMatch(home, /DashboardSchedule/);
});
