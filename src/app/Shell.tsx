import Link from "next/link";
import type { ReactNode } from "react";
import type { Membership } from "@/lib/session";

export default function Shell({ name, memberships, isFreelancer, active, children }: {
  name: string; memberships: Membership[]; isFreelancer: boolean; active: string; children: ReactNode;
}) {
  const isAdmin = memberships.some((m) => m.role === "admin");
  const org = memberships[0]?.orgs;
  const tabs: [string, string, boolean][] = [
    ["/", "Shows", true],
    ["/calendar", "My calendar", isFreelancer],
    ["/team", "Team & invites", isAdmin],
    ["/billing", "Billing", memberships.length > 0],
  ];
  return (
    <div className="shell">
      <header className="top">
        <Link href="/" className="brand">MyAVSpace <span className="pill">Pilot</span></Link>
        <nav>
          {tabs.filter((t) => t[2]).map(([href, label]) => (
            <Link key={href} href={href} className={active === href ? "on" : ""}>{label}</Link>
          ))}
        </nav>
        <div className="who">
          <span><b>{name}</b>{org ? ` · ${org.name}` : isFreelancer ? " · Freelancer" : ""}</span>
          <form action="/auth/signout" method="post"><button className="link">Sign out</button></form>
        </div>
      </header>
      <div className="banner">Invite-only pilot. All events and people are fictional. Billing is off.</div>
      <main className="page">{children}</main>
    </div>
  );
}

export const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const fmtTime = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const money = (n: number | string) => Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" });
