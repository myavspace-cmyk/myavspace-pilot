import "./landing.css";
import "./landing-vision.css";
import Icon, { iconPaths } from "./icons";
import type { CSSProperties } from "react";
import { CATEGORY_PHOTOS, ROLE_ICONS, STRIP_ICONS, categoriesOf, ecosystemOf, platformOf, stripPhoto, type LandingContent } from "@/lib/landing";
import { featureOn } from "@/lib/flags";
import { COMMITMENT, CONNECTED, DIFFERENT, FUTURE, JOIN_PATH, PILLARS, POSITIONING } from "@/lib/landing-vision";

// Diagram labels longer than one short line wrap onto two lines at the space nearest the middle.
const twoLines = (s: string) => {
  if (s.length <= 13 || !s.includes(" ")) return [s];
  const mid = s.length / 2; let at = -1;
  for (let i = 0; i < s.length; i++) if (s[i] === " " && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
  return [s.slice(0, at), s.slice(at + 1)];
};

// Example show for the hero panel. Fictional data, labelled as an example on the page.
const EXAMPLE: [string, string, string][] = [
  ["done", "Quote approved", "Acme Planning approved revision 2: $48,250.00"],
  ["done", "Gear list ready", "214 items, no warehouse shortages"],
  ["now", "Crew 12 of 14 confirmed", "2 stagehands with Lakeside Labor"],
  ["next", "Show sheet", "Call 6:00 AM, Ballroom B"],
  ["next", "Wrap", "Hours approved, invoices recorded, recap"],
];

// The public landing page for signed-out visitors. Everything on it comes from Content Management > Landing page.
// Photos are optional: until an admin uploads one, each spot shows a lit-stage treatment instead of a stock picture.
export default function Landing({ c, preview }: { c: LandingContent; preview?: boolean }) {
  const h = c.hero;
  // Vision sections (#44) ship disabled: landing_vision. Off = today's landing page.
  const vision = featureOn("landing_vision");
  const cats = categoriesOf(c).filter((x) => x.show);
  const pages = new Set(c.pages ?? []);
  const email = c.contact?.support_email;
  const social = Object.entries(c.footer.social ?? {}).filter(([, v]) => v);
  const year = new Date().getFullYear();
  const nodes = ecosystemOf(c.ecosystem.nodes);
  // Join headline: each line stays on one line ("OPEN MARKETPLACE" included). The font size follows the column width and
  // the longer line's length, so it never overflows at any width.
  const fit = { "--fit": Math.max(8, c.join.title1.length, c.join.title2.length) } as CSSProperties;
  const pf = platformOf(c);
  const roles = pf.roles.cards.filter((r) => r.show);
  const closed = c.contact?.registration_open === false;
  return (
    <div className={`lp${h.image ? " lp-fixed" : ""}`}>
      {/* Fixed photo behind the whole page (stays put while content scrolls; works on iOS, unlike background-attachment: fixed). */}
      {h.image && <div className="lp-bg" aria-hidden="true"><img src={h.image} alt="" fetchPriority="high" decoding="async"
        {...(h.image === "/brand/hero-live-events.webp" ? { srcSet: "/brand/hero-live-events-1000.webp 1000w, /brand/hero-live-events.webp 1672w", sizes: "100vw" } : {})} /></div>}
      {preview && <div className="lp-preview" role="status">Preview of the draft. Visitors still see the published version.</div>}
      {c.banner.show && c.banner.text && <div className="lp-banner">{c.banner.text}{c.banner.link && <> <a href={c.banner.link}>{c.banner.link_label || "Learn more"}</a></>}</div>}

      <header className="lp-hero">
        {h.image ? (h.image_alt ? <span className="lp-sr">{h.image_alt}</span> : null) : <><div className="lp-stage" aria-hidden="true"><i /><i /><i /><i /><b /></div><div className="lp-hero-shade" aria-hidden="true" /></>}
        <nav className="lp-top" aria-label="Site">
          <div className="lp-top-links">{pf.roles.show && roles.length > 0 && <a href="#who" className="lp-nav-x">Who it&apos;s for</a>}{pf.workflow.show && <a href="#how" className="lp-nav-x">How it works</a>}{c.explore.show && <a href="#explore">Explore</a>}{vision && <a href="#future" className="lp-nav-x">Vision</a>}
            <a href="/signup" className="lp-btn lp-btn-pri lp-btn-sm" data-testid="lp-join">{h.join_label || "JOIN MAVS"}</a>
            <a href="/login" className="lp-btn lp-btn-ghost lp-btn-sm" data-testid="lp-login">{h.login_label || "LOGIN"}</a></div>
        </nav>
        <div className="lp-hero-in">
          <div className="lp-hero-copy">
            <img src="/brand/logo-watermark-white.png" alt="MyAVSpace, MAVS Ventures" className="lp-logo" />
            {vision && <p className="lp-eyebrow" data-testid="lp-positioning">{POSITIONING}</p>}
            <h1 className="lp-h1"><span>{h.title1}</span><span className="lp-purple">{h.title2}</span></h1>
            <p className="lp-tagline">{h.tagline}</p>
            <p className="lp-lead">{h.body}</p>
          </div>
          {h.show_phones && <figure className="lp-example" data-testid="lp-example" aria-labelledby="lp-ex-cap">
            {h.phone1_image || h.phone2_image ? <div className="lp-shots">{[h.phone1_image, h.phone2_image].filter(Boolean).map((src, i) =>
              <img key={i} src={src} alt={`MyAVSpace screen ${i + 1}`} className="lp-example-shot" data-testid="lp-shot" />)}</div> : <>
              <div className="lp-ex-head"><div><b>Northwind Summit 2026</b><span>Lakeside Convention Center, Chicago · Mar 3 to 5</span></div><span className="lp-ex-chip">Staffing</span></div>
              <ol className="lp-ex-steps">{EXAMPLE.map(([st, t, d]) => <li key={t} className={`lp-ex-${st}`}><span className="lp-ex-dot" aria-hidden="true">{st === "done" ? <Icon name="check" size={13} strokeWidth={3} /> : null}</span>
                <span><b>{t}</b><span>{d}</span></span><span className="lp-sr">{st === "done" ? "(done)" : st === "now" ? "(in progress)" : "(next)"}</span></li>)}</ol>
              <div className="lp-ex-teams" aria-label="Teams on this show">{["Planner", "Production", "Labor", "Crew"].map((x) => <span key={x}>{x}</span>)}</div>
            </>}
            <figcaption id="lp-ex-cap" className="lp-phones-note">{h.phone1_image || h.phone2_image ? "Example screens" : "Example show with fictional data"}</figcaption>
          </figure>}
        </div>
      </header>

      {pf.pilot.show && pf.pilot.text && <p className="lp-pilot" data-testid="lp-pilot"><b>Pilot</b>{pf.pilot.text}</p>}

      {vision && <>      <section id="connected" className="lp-sec" aria-labelledby="lp-connected" data-testid="lp-connected">
        <div className="lp-wrap">
          <h2 id="lp-connected" className="lp-h2">{CONNECTED.title}</h2>
          <p className="lp-sub">{CONNECTED.body}</p>
          <ul className="lp-four">{CONNECTED.pillars4.map((x) => <li key={x.title}><b>{x.title}</b><span>{x.body}</span></li>)}</ul>
        </div>
      </section></>}

      {vision && <>      <section id="pillars" className="lp-sec lp-how-sec" aria-labelledby="lp-pillars">
        <div className="lp-wrap">
          <h2 id="lp-pillars" className="lp-h2">Six pillars, one platform</h2>
          <p className="lp-sub">Everything the platform does falls under six pillars. Each one already works in the pilot, and each keeps growing.</p>
          <ul className="lp-pillars">{PILLARS.map((x) => <li key={x.key} className="lp-pillar" data-testid="lp-pillar">
            <span className="lp-cat-ico"><Icon name={x.icon} size={22} /></span><h3>{x.title}</h3><p>{x.body}</p>
            <p className="lp-today"><span className="lp-now">Today</span>{x.today}</p></li>)}</ul>
        </div>
      </section></>}

      {pf.roles.show && roles.length > 0 && <section id="who" className="lp-sec" aria-labelledby="lp-who">
        <div className="lp-wrap">
          <h2 id="lp-who" className="lp-h2">{pf.roles.title}</h2>
          <p className="lp-sub">{pf.roles.subtitle}</p>
          <ul className="lp-roles">{roles.map((r) => <li key={r.key} className="lp-role" data-testid="lp-role" data-role={r.key}>
            <span className="lp-cat-ico"><Icon name={ROLE_ICONS[r.key] ?? "sparkles"} size={22} /></span>
            {vision && JOIN_PATH[r.key] && <span className="lp-join-path" data-testid="lp-join-path">{JOIN_PATH[r.key]}</span>}
            <h3>{r.title}</h3>{r.who && <p className="lp-role-who">{r.who}</p>}
            <ul className="lp-benefits lp-role-list">{r.benefits.map((b) => <li key={b}><span className="lp-check"><Icon name="check" size={14} strokeWidth={2.5} /></span>{b}</li>)}
              {r.planned.map((b) => <li key={b} className="lp-planned" data-testid="lp-planned"><span className="lp-soon">Planned</span>{b}</li>)}</ul>
          </li>)}</ul>
        </div>
      </section>}

      {vision && <>      <section id="different" className="lp-sec" aria-labelledby="lp-different">
        <div className="lp-wrap">
          <h2 id="lp-different" className="lp-h2">{DIFFERENT.title}</h2>
          <p className="lp-sub">{DIFFERENT.subtitle}</p>
          <ul className="lp-diff">{DIFFERENT.challenges.map((x) => <li key={x.problem} data-testid="lp-challenge">
            <span className="lp-diff-p">{x.problem}</span><b>{x.answer}</b>
            <span className="lp-today"><span className="lp-now">Today</span>{x.today}</span>
            <span className="lp-today"><span className="lp-soon">Next</span>{x.next}</span></li>)}</ul>
        </div>
      </section></>}

      {pf.workflow.show && pf.workflow.steps.length > 0 && <section id="how" className="lp-sec lp-how-sec" aria-labelledby="lp-how">
        <div className="lp-wrap">
          <h2 id="lp-how" className="lp-h2">{pf.workflow.title}</h2>
          <p className="lp-sub">{pf.workflow.subtitle}</p>
          <ol className="lp-flow">{pf.workflow.steps.map((st, i) => <li key={i} data-testid="lp-step"><span className="lp-flow-n" aria-hidden="true">{i + 1}</span><b>{st.title}</b><span>{st.body}</span></li>)}</ol>
          {pf.workflow.note && <p className="lp-flow-note">{pf.workflow.note}</p>}
        </div>
      </section>}

      {c.explore.show && <section id="explore" className="lp-sec" aria-labelledby="lp-explore">
        <div className="lp-wrap">
          <h2 id="lp-explore" className="lp-h2">{c.explore.title}</h2>
          <p className="lp-sub">{c.explore.subtitle}</p>
          <ul className="lp-cats">{cats.map((x) => {
            const ph = CATEGORY_PHOTOS[x.key];
            const inner = <>
              {x.image ? <img src={x.image} alt={x.image_alt || ""} loading="lazy" decoding="async" className="lp-cat-img" />
                : ph ? <img src={ph.src} srcSet={ph.srcSet} sizes="(max-width: 640px) 50vw, (max-width: 1360px) 33vw, 440px" width={800} height={600}
                  alt={x.image_alt || ""} loading="lazy" decoding="async" className="lp-cat-img" data-testid="lp-cat-photo" />
                : <span className={`lp-cat-fill lp-fill-${x.key}`} aria-hidden="true" />}
              <span className="lp-cat-shade" aria-hidden="true" />
              <span className="lp-cat-body"><span className="lp-cat-ico"><Icon name={x.icon} size={22} /></span><b>{x.title}</b><span className="lp-cat-desc">{x.desc}</span>
                {!x.link && <span className="lp-soon">Coming soon</span>}</span></>;
            return <li key={x.key}>{x.link ? <a href={x.link} className="lp-cat" data-testid="lp-cat">{inner}</a> : <div className="lp-cat lp-cat-off" data-testid="lp-cat">{inner}</div>}</li>;
          })}</ul>
        </div>
      </section>}

      {vision && <>      <section id="future" className="lp-sec lp-how-sec" aria-labelledby="lp-future" data-testid="lp-future">
        <div className="lp-wrap">
          <h2 id="lp-future" className="lp-h2">{FUTURE.title}</h2>
          <p className="lp-sub" data-testid="lp-future-intro">{FUTURE.intro}</p>
          <ul className="lp-future">{FUTURE.items.map((x) => <li key={x.topic} data-testid="lp-future-item"><span className="lp-future-topic">{x.topic}</span><b>{x.title}</b><span>{x.body}</span></li>)}</ul>
        </div>
      </section></>}

      {vision && <>      <section id="commitment" className="lp-sec" aria-labelledby="lp-commitment">
        <div className="lp-wrap lp-commit">
          <h2 id="lp-commitment" className="lp-h2">{COMMITMENT.title}</h2>
          <p className="lp-sub">{COMMITMENT.body}</p>
          <ul className="lp-benefits">{COMMITMENT.points.map((b) => <li key={b}><span className="lp-check"><Icon name="check" size={16} strokeWidth={2.5} /></span>{b}</li>)}</ul>
        </div>
      </section></>}

      {(c.ecosystem.show || c.join.show) && <section className="lp-sec lp-eco-sec" aria-labelledby="lp-join">
        <div className="lp-wrap lp-two">
          {c.ecosystem.show && <figure className="lp-eco">
            <svg viewBox="-20 -20 680 680" role="img" aria-label={`MyAVSpace connects ${nodes.map((n) => n.label).join(", ")} in one network`} data-nodes={nodes.length}>
              <defs><radialGradient id="lpglow"><stop offset="0" stopColor="#8208C9" stopOpacity=".55" /><stop offset="1" stopColor="#8208C9" stopOpacity="0" /></radialGradient></defs>
              <circle cx="320" cy="320" r="190" fill="url(#lpglow)" />
              {nodes.map((n, i) => { const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2; const R = nodes.length > 8 ? 238 : 232; const r = nodes.length > 8 ? 34 : 38;
                const x = 320 + Math.cos(a) * R; const y = 320 + Math.sin(a) * R; const below = Math.sin(a) > 0.3; const ls = twoLines(n.label);
                return <g key={n.label} data-testid="lp-eco-node">
                  <line x1={320 + Math.cos(a) * 92} y1={320 + Math.sin(a) * 92} x2={x - Math.cos(a) * (r + 2)} y2={y - Math.sin(a) * (r + 2)} className="lp-eco-line" />
                  <circle cx={x} cy={y} r={r} className="lp-eco-node" />
                  <svg x={x - 14} y={y - 14} width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#c77dff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: iconPaths(n.icon) }} />
                  <text x={x} y={below ? y + r + 22 : y - r - 12} textAnchor="middle" className="lp-eco-label">
                    {ls.map((l, k) => <tspan key={k} x={x} dy={k ? "1.1em" : below ? "0" : `${-(ls.length - 1) * 1.1}em`}>{l}</tspan>)}</text></g>; })}
              <circle cx="320" cy="320" r="88" className="lp-eco-core" />
              <image href="/brand/logo-watermark-white.png" x="252" y="285" width="136" height="70" />
            </svg>
          </figure>}
          {c.join.show && <div className="lp-join">
            <h2 id="lp-join" className="lp-h2 lp-h2-big lp-h2-fit" style={fit} data-testid="lp-join-title"><span>{c.join.title1}</span><span className="lp-purple">{c.join.title2}</span></h2>
            <p className="lp-tagline">{c.join.subtitle}</p>
            <p className="lp-lead">{c.join.body}</p>
            <ul className="lp-benefits">{c.join.benefits.map((b) => <li key={b}><span className="lp-check"><Icon name="check" size={16} strokeWidth={2.5} /></span>{b}</li>)}</ul>
            <a href="/signup" className="lp-btn lp-btn-pri">{c.join.cta_label || "JOIN MAVS"}</a>
            {closed && <p className="lp-closed" data-testid="lp-closed">{c.contact?.registration_closed_message || "New sign-ups are paused for now."}</p>}
          </div>}
        </div>
      </section>}

      {c.strip.show && <section className="lp-strip" aria-label="Live events industry">
        {c.strip.images.map((s, i) => { const ph = stripPhoto(s.label ?? "", i); return <div key={i} className="lp-strip-cell">
          {s.image ? <img src={s.image} alt={s.alt || s.label} loading="lazy" decoding="async" />
            : ph ? <img src={ph.src} srcSet={ph.srcSet} sizes="(max-width: 640px) 50vw, (max-width: 980px) 33vw, 17vw" width={800} height={600}
              alt={s.alt || s.label || ""} loading="lazy" decoding="async" data-testid="lp-strip-photo" />
            : <span className={`lp-strip-fill lp-sf-${i % 6}`} aria-hidden="true"><Icon name={STRIP_ICONS[i % 6]} size={34} strokeWidth={1.25} /></span>}
          {s.label && <span className="lp-strip-label">{s.label}</span>}</div>; })}
      </section>}

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-brand"><img src="/brand/logo-watermark-white.png" alt="MyAVSpace" className="lp-logo-foot" /><p>{c.footer.about}</p>
            {social.length > 0 && <div className="lp-social">{social.map(([k, v]) => <a key={k} href={v} aria-label={k} rel="noopener" target="_blank"><Icon name={k} size={18} /></a>)}</div>}</div>
          <nav className="lp-foot-links" aria-label="Footer">
            <div><b>MyAVSpace</b>{pages.has("about") && <a href="/p/about">About MyAVSpace</a>}{c.explore.show && <a href="#explore">Explore the Marketplace</a>}<a href="/plans">Memberships</a>
              {pages.has("advertise") ? <a href="/p/advertise">Advertise with MAVS</a> : email ? <a href={`mailto:${email}?subject=Advertising%20on%20MyAVSpace`}>Advertise with MAVS</a> : null}</div>
            <div><b>Support</b><a href="/help">Help Center</a>{email ? <a href={`mailto:${email}`}>Contact Us</a> : <a href="/support/new">Contact Us</a>}<a href="/signup">Join MAVS</a><a href="/login">Log in</a></div>
            <div><b>Legal</b><a href="/legal/terms">Terms &amp; Conditions</a><a href="/legal/privacy">Privacy Policy</a><a href="/legal/guidelines">Community Guidelines</a></div>
          </nav>
        </div>
        <p className="lp-copy">© {year} {c.footer.copyright || "MAVS Ventures"}. All rights reserved.</p>
      </footer>
    </div>
  );
}
