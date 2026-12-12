// "@/app/Shell" for page tests: the real named exports (Chip, fmtDate, fmtTime, money, ...) and a plain wrapper as the
// default export, because the real Shell is an async server component that reads the session and notifications.
import { createElement } from "react";
export * from "../../../../src/app/Shell.tsx";
export default function Shell({ children, title, active }) {
  return createElement("div", { "data-shell": active, "data-title": title }, children);
}
