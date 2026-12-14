// Renders the show progress tracker component (src/app/events/[id]/ShowProgress.tsx). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { showProgress } from "../../src/lib/show-progress.ts";

let render, SP, loadError = null;
try { ({ renderToStaticMarkup: render } = await import("react-dom/server")); ({ default: SP } = await import("../../src/app/events/[id]/ShowProgress.tsx")); }
catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

const inp = { role: "production", eventId: "EV", today: "2026-12-14", start: "2026-12-20", end: "2026-12-21", eventStatus: "approved",
  productionName: "Northstar Production", plannerName: "Bright Events", laborNames: { L: "Lakeside Labor" }, quotes: [{ status: "approved" }], changes: [],
  reqs: [{ id: "a", status: "routed", headcount: 2, labor_org: "L" }], offers: [{ request_id: "a", status: "confirmed" }], hours: [], gear: { sections: 2, empty: 0, flags: 0, units: 9, short: 1 }, invoices: [] };

test("tracker shows stage, next action, owner, readiness and the stored status unchanged", { skip }, () => {
  const html = render(SP({ p: showProgress(inp), eventStatus: "approved" }));
  assert.match(html, /data-testid="show-progress"/); assert.match(html, /data-testid="sp-event-status">approved</);
  assert.match(html, /data-testid="sp-stage">Crew</); assert.match(html, /Lakeside Labor/);
  assert.match(html, /Crew confirmed 1\/2/); assert.match(html, /Gear not ready/); assert.match(html, /Client approval: Quote approved/);
  assert.equal((html.match(/data-testid="sp-step"/g) ?? []).length, 6);
  assert.match(html, /href="\/events\/EV\/gear"/); assert.match(html, /Gear shortages/);
});
test("without gear access there is no gear chip and no gear link", { skip }, () => {
  const html = render(SP({ p: showProgress({ ...inp, gear: null }), eventStatus: "approved" }));
  assert.doesNotMatch(html, /data-testid="sp-gear"/); assert.doesNotMatch(html, /\/gear"/); assert.match(html, /Managed by the production company/);
});
test("planner chip says positions filled, not confirmed; no-gear-list chip is neutral", { skip }, () => {
  const pl = render(SP({ p: showProgress({ ...inp, role: "planner", offers: [], hours: null, gear: null, reqs: [{ id: "a", status: "filled", headcount: 2, labor_org: "L" }] }), eventStatus: "staffing" }));
  assert.match(pl, /Crew filled 2\/2/); assert.doesNotMatch(pl, /confirmed 0/);
  const none = render(SP({ p: showProgress({ ...inp, gear: { sections: 0, empty: 0, flags: 0, units: 0, short: 0 } }), eventStatus: "approved" }));
  assert.match(none, /class="chip "[^>]*data-testid="sp-gear">\s*No gear list/);
});
