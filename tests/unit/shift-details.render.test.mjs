import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ShiftDetails from "../../src/app/schedule/ShiftDetails.tsx";

const render = (props) => renderToStaticMarkup(React.createElement(ShiftDetails, props));

test("shift details show supplied call, rate and location with navigation", () => {
  const html = render({ call: "8:00 AM", hours: 11, rate: "$38/h", location: "Miami Beach, FL", eventHref: "/events/e1" });
  for (const value of ["8:00 AM", "11 h", "$38/h", "Miami Beach, FL", 'href="/events/e1"', "query=Miami%20Beach%2C%20FL"]) {
    assert.ok(html.includes(value), value);
  }
  assert.match(html, /<details/);
});

test("missing details do not invent a rate or link to an unshared show", () => {
  const html = render({ call: null, hours: undefined, rate: null, location: null, eventHref: "#" });
  assert.equal((html.match(/Not provided/g) ?? []).length, 4);
  assert.doesNotMatch(html, /Open in Maps|View show|href=/);
});
