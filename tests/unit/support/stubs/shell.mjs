// "@/app/Shell" for page tests: the real named exports (Chip, fmtDate, fmtTime, money, ...) and a plain wrapper as the
// default export, because the real Shell is an async server component that reads the session and notifications.
import { createElement } from "react";
export * from "../../../../src/app/Shell.tsx";
// Mirrors the real Shell's <main className={fx ? "fx" : undefined}> so pages' freelancer scope is testable.
export default function Shell({ children, title, active, fx, pd }) {
  return createElement("main", { "data-shell": active, "data-title": title, className: fx ? "fx" : pd ? "pd" : undefined }, children);
}
