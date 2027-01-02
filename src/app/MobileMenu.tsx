"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import PwaInstall from "./PwaInstall";
import UnreadBadge from "./UnreadBadge";
import { useEffect, useState } from "react";
import LucideIcon from "./LucideIcon";
import { isTechnicianMenuItem, splitTechnicianItems } from "@/lib/technician-menu";

export type MItem = { href: string; label: string; icon: string; group?: string };
// Slide-up workstation menu (switch: menu_organizer): the bottom is one bar in the brand color with the workstation
// name and an arrow (no shortcut slots). It pops the full list up, in the standard order. The phone popup is navigation
// only (owner, 2026-12-31).
export type MSheet = { title: string; ws: string; items: MItem[]; hidden: MItem[]; groups?: MGroup[] };
// Super Admin workstation: the popup holds the MAVS Admin sections, grouped, instead of the workstation list (owner,
// 2027-01-01). On phones this replaces the admin section list at the top of admin pages; computers keep the left column.
export type MGroup = { title: string; items: (MItem & { lucide?: string; current?: boolean })[] };
const Ico = ({ html }: { html: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;

// Phone menu: hamburger opens a right-side drawer (menu + Sign out). The work shortcuts live in a collapsible bar at the bottom
// of the screen instead of the drawer. Only one of the two is open at a time.
export default function MobileMenu({ active, bottom, rest, name, role, avatar, barLabel, logo, unread = 0, unreadAt = "", workstation, subaccounts = [], fixedShortcuts = false, sheet, hideBottom = false, groupTechnicians = false }: {
  active: string; bottom: MItem[]; rest: MItem[]; name: string; role: string; avatar: React.ReactNode; barLabel: string; logo?: ReactNode; unread?: number; unreadAt?: string; workstation?: string; subaccounts?: MItem[]; sheet?: MSheet; fixedShortcuts?: boolean; hideBottom?: boolean; groupTechnicians?: boolean;
}) {
  const [menu, setMenu] = useState<"drawer" | "bar" | "sheet" | null>(null);
  const open = menu === "drawer";
  const setOpen = (v: boolean) => setMenu(v ? "drawer" : null);
  const hasBar = !hideBottom && (bottom.length > 0 || !!sheet?.items.length || !!sheet?.hidden.length || !!sheet?.groups?.length);
  const sheetOpen = menu === "sheet";
  // Grouped items (Platform Administration, when workstations are on) follow the workstation's own items.
  // With workstations on, Dashboard and Messages always come first, in that order; Notifications are on the Dashboard (owner, 2026-12-31).
  const FIXED = workstation ? ["/", "/messages"] : [];
  const own = rest.filter((i) => !i.group);
  const ordered = [...FIXED.map((h) => own.find((i) => i.href === h)).filter((i): i is MItem => !!i),
    ...own.filter((i) => !FIXED.includes(i.href)), ...rest.filter((i) => i.group)];
  useEffect(() => {
    document.body.classList.toggle("has-tm", hasBar);
    document.body.classList.toggle("has-fixed-shortcuts", hasBar && fixedShortcuts && !sheet);
    document.body.classList.toggle("has-msheet", hasBar && !!sheet);
    return () => { document.body.classList.remove("has-tm", "has-fixed-shortcuts", "has-msheet"); };
  }, [hasBar, fixedShortcuts, sheet]);
  useEffect(() => {
    if (!sheetOpen) return;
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
      <Ico html={i.icon} />{i.label}{i.href === "/" && <UnreadBadge initial={unread} at={unreadAt} />}
    </Link>
    );
  };
  const technicianParts = splitTechnicianItems(groupTechnicians ? sheet?.items ?? [] : []);
  const groupRow = groupTechnicians && bottom.length > 0 && bottom.every((i) => isTechnicianMenuItem(i.href));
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
          <div className="tmenu msheet-on" data-testid="tmenu">
            {sheetOpen && <button type="button" className="ms-bg" aria-label={`Close ${sheet.title}`} tabIndex={-1} onClick={() => setMenu(null)} />}
            <div id="m-sheet" className={`msheet${sheetOpen ? " open" : ""}`} role="dialog" aria-modal="false" aria-label={sheet.title} inert={!sheetOpen} aria-hidden={!sheetOpen} data-testid="msheet">
              {sheet.groups?.length ? (
                <div className="ms-list" data-testid="ms-admin">{sheet.groups.map((g) => (
                  <div key={g.title || "overview"} className="ms-group" role="group" aria-label={g.title || "Overview"}>
                    {g.title && <span className="ms-gh" role="heading" aria-level={2}>{g.title}</span>}
                    {g.items.map((i) => (
                      <Link key={i.href} href={i.href} className={i.current ? "on" : ""} aria-current={i.current ? "page" : undefined} onClick={() => setMenu(null)}>
                        <LucideIcon name={i.lucide ?? "presentation"} size={22} />{i.label}
                      </Link>
                    ))}
                  </div>
                ))}</div>
              ) : (
                <div className="ms-list">{groupTechnicians ? <>{technicianParts.before.map(link)}
                  {technicianParts.group.length > 0 && <div className="technician-menu-group" role="group" aria-label="Technician features">{technicianParts.group.map(link)}</div>}
                  {technicianParts.after.map(link)}</> : sheet.items.map(link)}
                  {sheet.items.length === 0 && <p className="ms-empty">No pages here.</p>}</div>
              )}
            </div>
            <button type="button" className="tm-bar" aria-expanded={sheetOpen} aria-controls="m-sheet" onClick={() => setMenu(sheetOpen ? null : "sheet")} data-testid="tm-tab">
              {sheet.title}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
            </button>
          </div>
        )}
        {!sheet && hasBar && (
          <div className={`tmenu${fixedShortcuts ? " fixed-shortcuts" : ""}`} data-testid="tmenu">
            <div className={groupRow ? "tm-row technician-menu-group" : "tm-row"} id="tm-row" style={{ ["--n" as string]: bottom.length }} hidden={!fixedShortcuts && menu !== "bar"} role="group" aria-label={barLabel} data-testid="tm-row">{bottom.map(link)}</div>
            {!fixedShortcuts && <button type="button" className="tm-bar" aria-expanded={menu === "bar"} aria-controls="tm-row" onClick={() => setMenu(menu === "bar" ? null : "bar")} data-testid="tm-bar">
              {barLabel}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
            </button>}
          </div>
        )}
      </nav>
    </>
  );
}
