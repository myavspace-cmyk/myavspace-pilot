"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export type MItem = { href: string; label: string; icon: string };
const Ico = ({ html }: { html: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;

// Phone menu: hamburger in the top bar opens a right-side drawer. Shortcuts sit in one outlined group, Sign out at the bottom.
export default function MobileMenu({ active, top, group, rest, name, role, avatar }: {
  active: string; top: MItem[]; group: MItem[]; rest: MItem[]; name: string; role: string; avatar: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("dr-open", open);
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); document.body.classList.remove("dr-open"); };
  }, [open]);
  useEffect(() => { setOpen(false); }, [active]);
  const link = (i: MItem) => (
    <Link key={i.href} href={i.href} className={active === i.href ? "on" : ""} aria-current={active === i.href ? "page" : undefined} onClick={() => setOpen(false)}>
      <Ico html={i.icon} />{i.label}
    </Link>
  );
  return (
    <>
      <button type="button" className="hamb" aria-label="Open menu" aria-expanded={open} aria-controls="m-drawer" onClick={() => setOpen(true)} data-testid="hamb">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      <nav className="mnav" aria-label="Main menu">
        {open && <button type="button" className="dr-bg" aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} />}
        <div id="m-drawer" className={`drawer${open ? " open" : ""}`} role="dialog" aria-modal="true" aria-label="Menu" data-testid="drawer">
          <div className="dr-h"><div className="logo"><i></i>MyAVSpace</div>
            <button type="button" className="dr-x" aria-label="Close menu" onClick={() => setOpen(false)} data-testid="drawer-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>
          <div className="dr-nav">
            {top.map(link)}
            {group.length > 1 && <div className="nav-grp dr-shortcuts" role="group" aria-label="Work shortcuts" data-testid="drawer-grp">{group.map(link)}</div>}
            {group.length === 1 && link(group[0])}
            <div className="nav-sep" role="presentation" />
            {rest.map(link)}
          </div>
          <div className="dr-user">{avatar}<div style={{ minWidth: 0, flex: 1 }}><b>{name}</b><span>{role}</span></div>
            <form action="/auth/signout" method="post"><button className="btn sm" data-testid="drawer-signout">Sign out</button></form></div>
        </div>
      </nav>
    </>
  );
}
