// Freelancer booking protection (src/lib/booking-protection.ts). Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clashesFor, clashText, span, waitingFor } from "../../src/lib/booking-protection.ts";

const C = (key, date, time, hours, status = "confirmed", title = `Show ${key}`) => ({ key, title, date, time, hours, status });
const offer = (o = {}) => ({ key: "o", title: "Offer", date: "2026-12-20", time: "13:00:00", hours: 6, status: "sent", ...o });
const kinds = (x) => x.map((c) => c.kind);
const none = new Map();

test("time-level overlap with a booked call; same day but hours apart is NOT an overlap", () => {
  assert.deepEqual(kinds(clashesFor(offer(), [C("a", "2026-12-20", "07:00:00", 8)], none)), ["overlap"]);   // 07-15 vs 13-19
  assert.deepEqual(kinds(clashesFor(offer(), [C("a", "2026-12-20", "06:00:00", 5)], none)), [], "06-11 then 13-19: 2 h apart, fine");
});
test("tight turnaround (< 60 min) is flagged with the gap; exactly back-to-back counts as 0 min", () => {
  const t = clashesFor(offer(), [C("a", "2026-12-20", "07:00:00", 5.5)], none);   // ends 12:30
  assert.deepEqual(t.map((c) => [c.kind, c.gapMin]), [["tight", 30]]);
  assert.deepEqual(clashesFor(offer(), [C("a", "2026-12-20", "19:00:00", 4)], none).map((c) => [c.kind, c.gapMin]), [["tight", 0]]);
});
test("overnight calls cross midnight correctly", () => {
  assert.deepEqual(kinds(clashesFor(offer({ date: "2026-12-21", time: "02:00:00", hours: 4 }), [C("a", "2026-12-20", "20:00:00", 8)], none)), ["overlap"]);  // 20:00-04:00
  const s = span({ date: "2026-12-20", time: "22:00:00", hours: 4 }); assert.equal(s.end - s.start, 240);
});
test("another unanswered offer that overlaps is flagged separately; declined, unavailable and the offer itself are ignored", () => {
  assert.deepEqual(kinds(clashesFor(offer(), [C("b", "2026-12-20", "12:00:00", 3, "sent"), C("c", "2026-12-20", "12:00:00", 3, "declined"),
    C("d", "2026-12-20", "12:00:00", 3, "unavailable"), C("o", "2026-12-20", "13:00:00", 6, "sent")], none)), ["also-offered"]);
  assert.deepEqual(kinds(clashesFor(offer(), [C("e", "2026-12-20", "12:00:00", 3, "change")], none)), ["overlap"], "a booked call with a pending change still counts");
});
test("availability marks: unavailable and limited, on every day an overnight offer touches", () => {
  const avail = new Map([["2026-12-21", "unavailable"], ["2026-12-20", "limited"]]);
  assert.deepEqual(kinds(clashesFor(offer({ time: "22:00:00", hours: 6 }), [], avail)), ["unavailable", "limited"]);
  assert.deepEqual(kinds(clashesFor(offer(), [], new Map([["2026-12-20", "available"]]))), []);
});
test("unknown call time is treated as the whole day (cautious)", () => {
  assert.deepEqual(kinds(clashesFor(offer({ time: null, hours: null }), [C("a", "2026-12-20", "23:00:00", 1)], none)), ["overlap"]);
});
test("ordering: overlaps first, then unavailable, tight, other offers, limited", () => {
  const avail = new Map([["2026-12-20", "limited"]]);
  const x = clashesFor(offer(), [C("b", "2026-12-20", "14:00:00", 1, "sent"), C("a", "2026-12-20", "18:00:00", 2), C("t", "2026-12-20", "19:30:00", 1)], avail);
  assert.deepEqual(kinds(x), ["overlap", "tight", "also-offered", "limited"]);
});
test("plain-language text and offer age", () => {
  const f = (d) => d, t = (x) => x.slice(0, 5);
  assert.equal(clashText({ kind: "overlap", with: { title: "Gala", date: "2026-12-20", time: "07:00:00", hours: 8 } }, f, t), "Overlaps your booked call: Gala, 2026-12-20 07:00");
  assert.equal(clashText({ kind: "tight", gapMin: 30, with: { title: "Gala", date: "2026-12-20", time: "07:00:00", hours: 8 } }, f, t), "Only 30 min between this and your booked call: Gala, 2026-12-20 07:00");
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(waitingFor("2026-12-20T11:30:00Z", now), "Sent just now"); assert.equal(waitingFor("2026-12-20T07:00:00Z", now), "Sent 5 h ago");
  assert.equal(waitingFor("2026-12-17T12:00:00Z", now), "Sent 3 days ago"); assert.equal(waitingFor(null, now), null); assert.equal(waitingFor("2026-12-21T00:00:00Z", now), null);
});
test("ships disabled; only the person's own data; a failed availability read is said, never ignored", () => {
  const sched = readFileSync("src/app/schedule/page.tsx", "utf8"), home = readFileSync("src/app/FreelancerHome.tsx", "utf8");
  assert.match(sched, /const protect = mode === "me" && featureOn\("booking_protection"\);/);
  assert.match(sched, /from\("profile_availability"\)\.select\("on_date, kind"\)\.eq\("user_id", s\.user\.id\)/);
  assert.match(sched, /\{availErr && <div className="mut" data-testid="avail-error">/);
  assert.match(home, /const protect = featureOn\("booking_protection"\);/); assert.match(home, /\{protect && offerNote\(r\)\}/);
  assert.doesNotMatch(readFileSync("src/lib/booking-protection.ts", "utf8"), /\.(insert|update|upsert|delete|rpc)\(/);
});
