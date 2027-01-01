"use client";
import { badgeText, useUnread } from "@/lib/unread-count";

// Purple circle with the unread notification count, beside "Dashboard" in the menus. Hidden at zero.
export default function UnreadBadge({ initial, at }: { initial: number; at: string }) {
  const n = useUnread(initial, at);
  if (n <= 0) return null;
  return (
    <span className="nav-badge" data-testid="nav-unread">
      <span aria-hidden="true">{badgeText(n)}</span>
      <span className="sr-only">{`, ${n} unread notification${n === 1 ? "" : "s"}`}</span>
    </span>
  );
}
