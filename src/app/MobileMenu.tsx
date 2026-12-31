"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import PwaInstall from "./PwaInstall";
import UnreadBadge from "./UnreadBadge";
import MenuOrganizer from "./MenuOrganizer";
import { useEffect, useState } from "react";

export type MItem = { href: string; label: string; icon: string; group?: string };
// Slide-up workstation menu (switch: menu_organizer): the workstation title sits above the 5 shortcuts and opens the
// full list from the bottom; "Organize" reorders, hides and resets it for this user.
export type MSheet = { title: string; ws: string; items: MItem[]; hidden: MItem[] };
const Ico = ({ html }: { html: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;

// Phone menu: hamburger opens a right-side drawer (menu + Sign out). The work shortcuts live in a collapsible bar at the bottom
// of the screen instead of the drawer. Only one of the two is open at a time.
export default function MobileMenu({ active, bottom, rest, name, role, avatar, barLabel, logo, unread = 0, unreadAt = "", workstation, subaccounts = [], fixedShortcuts = false, sheet }: {
  active: string; bottom: MItem[]; rest: MItem[]; name: string; role: string; avatar: React.ReactNode; barLabel: string; logo?: ReactNode; unread?: number; unreadAt?: string; workstation?: string; subaccounts?: MItem[]; sheet?: MSheet; fixedShortcuts?: boolean;
}) {
  const [menu, setMenu] = useState<"drawer" | "bar" | "sheet" | null>(null);
  const [organizing, setOrganizing] = useState(false);
  const open = menu === "drawer";
  const setOpen = (v: boolean) => setMenu(v ? "drawer" : null);
  const hasBar = bottom.length > 0 || !!sheet?.items.length || !!sheet?.hidden.length;
  const sheetOpen = menu === "sheet";
  // Grouped items (Platform Administration, when workstations are on) follow the workstation's own items.
  // With workstations on, Notifications, Dashboard and Messages always come first, in that order (agreed on Issue #12).
  const FIXED = workstation ? ["/notifications", "/", "/messages"] : [];
  const own = rest.filter((i) => !i.group);
  const ordered = [...FIXED.map((h) => own.find((i) => i.href === h)).filter((i): i is MItem => !!i),
    ...own.filter((i) => !FIXED.includes(i.href)), ...rest.filter((i) => i.group)];
  useEffect(() => {
    document.body.classList.toggle("has-tm", hasBar);
    document.body.classList.toggle("has-fixed-shortcuts", hasBar && (fixedShortcuts || !!sheet));
    document.body.classList.toggle("has-msheet", hasBar && !!sheet);
    return () => { document.body.classList.remove("has-tm", "has-fixed-shortcuts", "has-msheet"); };
  }, [hasBar, fixedShortcuts, sheet]);
  useEffect(() => {
    if (!sheetOpen) { setOrganizing(false); return; }
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sheetOpen]);
  useEffect(() => {
    document.body.classList.toggle("dr-open", open);
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); document.body.classList.remove("dr-open"); };
  }, [open]);
  useEffect(() => { setMenu(null); }, [active]);
  const link = (i: MItem) => {
    const isActive = active === i.href || (i.href.startsWith("/schedule?") && active === "/schedule");
    return (
    <Link key={i.href} href={i.href} className={isActive ? "on" : ""} aria-current={isActive ? "page" : undefined} onClick={() => setMenu(null)}>
      <Ico html={i.icon} />{i.label}{i.href === "/notifications" && <UnreadBadge initial={unread} at={unreadAt} />}
    </Link>
    );
  };
  return (
    <>
      <button type="button" className="hamb" aria-label="Open menu" aria-expanded={open} aria-controls="m-drawer" onClick={() => setOpen(true)} data-testid="hamb">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      <nav className="mnav" aria-label="Main menu">
        {open && <button type="button" className="dr-bg" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} />}
        <div id="m-drawer" className={`drawer${open ? " open" : ""}`} role="dialog" aria-modal="true" aria-label="Menu" data-testid="drawer">
          <div className="dr-h">{logo ?? <div className="logo"><i></i>MyAVSpace</div>}
            <button type="button" className="dr-x" aria-label="Close menu" onClick={() => setOpen(false)} data-testid="drawer-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>
          <div className="dr-nav">
            {workstation && <div className="ws-head m" data-testid="ws-head-m"><span className="ws-k">{workstation}</span></div>}
            {ordered.map((i, n) => (
              <span key={i.href} style={{ display: "contents" }}>
                {i.group && i.group !== ordered[n - 1]?.group && <span className="ws-k ws-gh" role="heading" aria-level={2}>{i.group}</span>}
                {link(i)}
              </span>
            ))}
            {subaccounts.length > 0 && <>
              <span className="ws-k ws-gh" role="heading" aria-level={2}>Subaccounts</span>
              {subaccounts.map(link)}
            </>}
          </div>
          <div className="drawer-install"><PwaInstall /></div>
          <div className="dr-user"><Link href="/profile" className="drawer-profile" onClick={() => setMenu(null)} aria-label={`Open profile for ${name}`}>{avatar}<div style={{ minWidth: 0, flex: 1 }}><b>{name}</b><span>{role}</span></div></Link>
            <form action="/auth/signout" method="post"><button className="btn sm" data-testid="drawer-signout">Sign out</button></form></div>
        </div>
        {sheet && hasBar && (
          <div className="tmenu fixed-shortcuts msheet-on" data-testid="tmenu">
            {sheetOpen && <button type="button" className="ms-bg" aria-label={`Close ${sheet.title}`} tabIndex={-1} onClick={() => setMenu(null)} />}
            <div id="m-sheet" className={`msheet${sheetOpen ? " open" : ""}`} role="dialog" aria-modal="false" aria-label={sheet.title} inert={!sheetOpen} aria-hidden={!sheetOpen} data-testid="msheet">
              <div className="ms-h"><b>{sheet.title}</b>
                {!organizing && <button type="button" className="btn sm" onClick={() => setOrganizing(true)} data-testid="ms-organize">Organize</button>}</div>
              {organizing
                ? <MenuOrganizer ws={sheet.ws} items={sheet.items} hidden={sheet.hidden} onDone={() => setOrganizing(false)} />
                : <div className="ms-list">{sheet.items.map(link)}
                    {sheet.items.length === 0 && <p className="ms-empty">Everything is hidden. Use Organize to show pages again.</p>}</div>}
            </div>
            <button type="button" className="tm-tab" aria-expanded={sheetOpen} aria-controls="m-sheet" onClick={() => setMenu(sheetOpen ? null : "sheet")} data-testid="tm-tab">
              {sheet.title}<svg viewBox="0 0 24 24" aria-hidden="true"><path d={sheetOpen ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} /></svg>
            </button>
            <div className="tm-row" id="tm-row" style={{ ["--n" as string]: bottom.length }} role="group" aria-label={sheet.title} data-testid="tm-row">{bottom.map(link)}</div>
          </div>
        )}
        {!sheet && hasBar && (
          <div className={`tmenu${fixedShortcuts ? " fixed-shortcuts" : ""}`} data-testid="tmenu">
            <div className="tm-row" id="tm-row" style={{ ["--n" as string]: bottom.length }} hidden={!fixedShortcuts && menu !== "bar"} role="group" aria-label={barLabel} data-testid="tm-row">{bottom.map(link)}</div>
            {!fixedShortcuts && <button type="button" className="tm-bar" aria-expanded={menu === "bar"} aria-controls="tm-row" onClick={() => setMenu(menu === "bar" ? null : "bar")} data-testid="tm-bar">
              {barLabel}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
            </button>}
          </div>
        )}
      </nav>
    </>
  );
}
