import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ProfileView from "../ProfileView";
import ReportLink from "@/app/ReportLink";
import { type Pro, headline, place, coverUrl } from "@/lib/pro";
import "../pro.css";

// Shareable technician profile. Privacy and visibility are enforced by pro_profile() in the database.
async function load(slug: string, as?: string) {
  const sb = await createClient();
  const [{ data: { user } }, { data }, { data: today }] = await Promise.all([
    sb.auth.getUser(), sb.rpc("pro_profile", { p_slug: slug, p_as: as === "public" || as === "member" ? as : null }), sb.rpc("pilot_today"),
  ]);
  return { user, p: data as (Pro & { restricted?: boolean; unavailable?: boolean }) | null, today: String(today ?? new Date().toISOString().slice(0, 10)) };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { p } = await load(slug);
  if (!p || p.unavailable) return { title: "Profile not available · MyAVSpace" };
  if (p.restricted) return { title: `${p.name} · MyAVSpace` };
  const h = headline(p); const loc = place(p);
  return { title: `${p.name}${h ? ` · ${h}` : ""} · MyAVSpace`, description: [h, loc, p.years != null && `${p.years}+ years in live events`].filter(Boolean).join(" · "),
    openGraph: p.visibility === "public" ? { images: [coverUrl(p)] } : undefined };
}

export default async function PublicProfile({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  if (!/^[a-z0-9-]{3,40}$/i.test(slug)) notFound();
  const { user, p, today } = await load(slug.toLowerCase(), sp.as);
  const preview = sp.as === "public" || sp.as === "member";
  const bar = (
    <div className="pub-bar">
      <Link href="/" aria-label="MyAVSpace home"><img src="/brand/logo-watermark-white.png" alt="MyAVSpace" className="pub-logo" /></Link>
      <span className="pro-sp" />
      {user ? <Link href="/" className="pro-btn sm ghost-w">Back to MyAVSpace</Link>
        : <><Link href={`/login`} className="pro-btn sm ghost-w">Log in</Link><Link href="/signup" className="pro-btn sm pri">Join MAVS</Link></>}
    </div>
  );
  if (!p) notFound();
  return (
    <div className="pub">
      {bar}
      <main className="pub-main">
        {preview && <p className="pro-warn pub-note" data-testid="preview-note">Preview: this is how your profile looks to {sp.as === "public" ? "visitors who aren't signed in" : "signed-in members"}. <Link href="/profile">Back to editing</Link></p>}
        {p.unavailable ? <div className="pro-card pub-msg"><h1>This profile isn&apos;t available</h1><p>The member may have made it private.</p></div>
          : p.restricted ? <div className="pro-card pub-msg" data-testid="restricted"><h1>{p.name}</h1><p>This profile is visible to signed-in MyAVSpace members.</p>
              <div className="pro-row wrap"><Link className="pro-btn pri" href={`/login`}>Log in to view</Link><Link className="pro-btn" href="/signup">Join MAVS</Link></div></div>
          : <>
            <ProfileView p={p} today={today} initialTab={sp.tab ?? "overview"} />
            {user && user.id !== p.id && <p className="small" style={{ marginTop: 16 }}><ReportLink type="user" id={p.id} /></p>}
          </>}
      </main>
    </div>
  );
}
