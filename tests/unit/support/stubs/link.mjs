import { createElement } from "react";
// next/link renders a plain anchor; tests check hrefs and accessible names, not client navigation.
export default function Link({ href, children, prefetch: _p, replace: _r, scroll: _s, ...rest }) {
  const h = typeof href === "string" ? href : `${href?.pathname ?? ""}${href?.search ?? ""}`;
  return createElement("a", { href: h, ...rest }, children);
}
