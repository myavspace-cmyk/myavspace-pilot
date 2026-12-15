// Renders the labor and gear checks component. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
let render, CC, loadError = null;
try { ({ renderToStaticMarkup: render } = await import("react-dom/server")); ({ default: CC } = await import("../../src/app/events/[id]/ConsistencyChecks.tsx")); }
catch (e) { loadError = e; }
const skip = loadError && !process.env.CI ? `React/TypeScript not installed here (${loadError.code ?? loadError.message})` : false;
if (loadError && process.env.CI) throw loadError;

test("issues render with level chips and links; none renders nothing; error renders the alert", { skip }, () => {
  const h = render(CC({ issues: [{ id: "gear-only:Video", level: "warn", text: "Video: 4 gear units listed but no video crew requested", href: "/events/E" },
    { id: "crew-only:Audio", level: "info", text: "Audio: crew requested but no audio gear listed", href: "/events/E/gear" }], error: false }));
  assert.match(h, /data-testid="consistency-checks"/); assert.equal((h.match(/data-testid="check"/g) ?? []).length, 2);
  assert.match(h, /data-level="warn"/); assert.match(h, /2 to review/);
  assert.equal(render(CC({ issues: [], error: false })), "");
  const e = render(CC({ issues: [], error: true })); assert.match(e, /data-testid="checks-error"/); assert.doesNotMatch(e, /consistency-checks/);
});
