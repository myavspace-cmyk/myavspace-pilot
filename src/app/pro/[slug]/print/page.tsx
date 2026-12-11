import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { type Pro, AVAIL, CATEGORY, EXP_KIND, SCORE, TRAVEL, fullDate, headline, mediaUrl, monthYear, place } from "@/lib/pro";
import { LEVEL_LABEL } from "@/lib/positions";
import PrintNow from "./PrintNow";
import "./print.css";

export const metadata: Metadata = { title: "Professional profile · MyAVSpace" };

// One-page professional profile for "Download PDF" (the browser's Save as PDF). Same privacy rules as the profile.
export default async function PrintProfile({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sb = await createClient();
  const { data } = await sb.rpc("pro_profile", { p_slug: slug.toLowerCase(), p_as: null });
  const p = data as (Pro & { restricted?: boolean; unavailable?: boolean }) | null;
  if (!p || p.restricted || p.unavailable) notFound();
  const h = headline(p); const loc = place(p);
  const contact = [p.email, p.phone, p.website].filter(Boolean);
  return (
    <main className="pp">
      <PrintNow />
      <header className="pp-h">
        {p.avatar && <img src={mediaUrl(p.avatar)!} alt="" style={{ objectPosition: p.avatar_pos }} />}
        <div><h1>{p.name}{p.account_verified ? " ✓" : ""}</h1>{h && <p className="pp-role">{h}</p>}
          <p>{[loc, p.years != null && `${p.years}+ years experience`, p.availability?.status && AVAIL[p.availability.status], p.travel_ready && TRAVEL[p.travel_ready]].filter(Boolean).join(" · ")}</p>
          {contact.length > 0 && <p>{contact.join(" · ")}</p>}</div>
        <img src="/brand/logo-watermark-white.png" alt="MyAVSpace" className="pp-logo" />
      </header>
      {p.bio && <section><h2>About</h2><p className="pre">{p.bio}</p></section>}
      <div className="pp-2">
        <section><h2>Positions</h2><ul>{p.positions.map((x) => <li key={x.position_id}><b>{x.acronym}</b> {x.title}{x.is_preferred ? " (preferred)" : ""} — {x.evaluated ? "Evaluated" : x.verified ? "Verified" : "Self-reported"}{x.level ? `, ${LEVEL_LABEL[x.level]}` : ""}</li>)}</ul>
          {p.skills.length > 0 && <><h2>Equipment &amp; software</h2><p>{p.skills.map((s) => s.name).join(", ")}</p></>}</section>
        <section><h2>Certifications</h2>{p.certs.length ? <ul>{p.certs.map((c) => <li key={c.id}>{c.name} — {c.status === "verified" ? "Verified" : "Self-reported"}{c.expires_on ? `, expires ${fullDate(c.expires_on)}` : ""}</li>)}</ul> : <p>None listed.</p>}
          {(p.service_areas.length > 0 || p.travel_radius != null) && <><h2>Service area</h2><p>{[p.service_areas.join(", "), p.travel_radius != null && `up to ${p.travel_radius} miles`].filter(Boolean).join(" · ")}</p></>}
          {p.reviews?.avg && <><h2>Reviews</h2><p>{p.reviews.avg.overall.toFixed(1)} / 5 from {p.reviews.count} review{p.reviews.count === 1 ? "" : "s"} · {SCORE.map(([k, l]) => `${l} ${p.reviews!.avg![k].toFixed(1)}`).join(" · ")}</p></>}</section>
      </div>
      {(p.experience ?? []).length > 0 && <section><h2>Experience</h2>{p.experience!.map((x) => <div key={x.id} className="pp-exp">
        <b>{x.title}</b>{x.company && ` · ${x.company}`} <span className="mut">({EXP_KIND[x.kind]}{x.location && `, ${x.location}`}, {x.start_on ? monthYear(x.start_on) : "?"} – {x.current ? "Present" : x.end_on ? monthYear(x.end_on) : "?"})</span>
        {x.description && <p className="pre">{x.description}</p>}</div>)}</section>}
      {(p.portfolio ?? []).filter((x) => !x.moderated_at).length > 0 && <section><h2>Selected work</h2><ul>{p.portfolio!.filter((x) => !x.moderated_at).slice(0, 8).map((x) => <li key={x.id}><b>{x.title}</b>{[x.category && CATEGORY[x.category], x.project_on && fullDate(x.project_on), x.positions.join(", ")].filter(Boolean).map((t) => ` · ${t}`)}</li>)}</ul></section>}
      <footer>MyAVSpace professional profile · myavspace…/pro/{p.slug}</footer>
    </main>
  );
}
