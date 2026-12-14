// Warehouse and rentals between companies: inventory, kit, gear list, shortage, rental request, offer, delivered,
// returned, wrap check-in. Each step as the person who does it; other companies can't see the renter's gear.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { as, must, skip, world } from "./lib.mjs";

let W, WH, PR, V, OUT;
before(async () => { if (skip) return; W = await world();
  [WH, PR, V, OUT] = await Promise.all(["warehouse", "productionAdmin", "vendorAdmin", "otherProduction"].map((k) => as(W.email[k]))); });

test("Warehouse → gear list → shortage → rental from another company → delivered → returned", { skip }, async () => {
  const org = W.org.production, ev = W.event.upcoming;
  const item = must(await WH.rpc("save_inventory_item", { p_org: org, p_item: null, p_name: "E2E wireless handheld", p_department: null, p_quantity: 4, p_notes: "", p_active: true }), "item");
  const kit = must(await WH.rpc("save_kit", { p_org: org, p_kit: null, p_name: "E2E audio kit", p_notes: "", p_items: [{ item_id: item, qty: 2 }] }), "kit");
  const sec = must(await PR.rpc("add_gear_section", { p_event: ev, p_label: "Main stage" }), "section");
  must(await PR.rpc("apply_kit", { p_section: sec, p_kit: kit, p_remember: false }), "apply kit");
  must(await PR.rpc("set_gear_line", { p_section: sec, p_item: item, p_qty: 9 }), "need more than we own");
  const short = must(await PR.rpc("warehouse_shortages", { p_org: org }), "shortages");
  assert.ok(short.some((s) => s.event_id === ev && s.short > 0), "shortage detected");
  assert.equal((await OUT.from("gear_lines").select("id").eq("event_id", ev)).data?.length ?? 0, 0, "rival can't see our gear list");
  const reqId = must(await PR.rpc("create_rental_request", { p_event: ev, p_lines: [{ label: "Wireless handheld", qty: 5 }], p_vendors: [W.org.vendor], p_note: "E2E" }), "rental request");
  const offer = must(await V.from("rental_offers").select("id").eq("request_id", reqId).single(), "vendor sees the request").id;
  must(await V.rpc("respond_rental_offer", { p_offer: offer, p_total: 400, p_note: "", p_decline: false, p_reason: "" }), "vendor offers");
  must(await PR.rpc("accept_rental_offer", { p_offer: offer }), "accept");
  must(await V.rpc("mark_rental_delivered", { p_offer: offer }), "delivered");
  must(await V.rpc("mark_rental_returned", { p_offer: offer }), "returned");
  assert.equal((await OUT.from("rental_requests").select("id").eq("id", reqId)).data?.length ?? 0, 0, "uninvolved company can't see the rental");
});
