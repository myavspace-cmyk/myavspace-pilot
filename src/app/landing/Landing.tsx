import "./landing.css";
import Icon, { iconPaths } from "./icons";
import { NODE_ICONS, STRIP_ICONS, type LandingContent } from "@/lib/landing";

// The public landing page for signed-out visitors. Everything on it comes from Content Management > Landing page.
// Photos are optional: until an admin uploads one, each spot shows a lit-stage treatment instead of a stock picture.
export default function Landing({ c, preview }: { c: LandingContent; preview?: boolean }) {
  const h = c.hero;
  const cats = c.explore.categories.filter((x) => x.show);
  const pages = new Set(c.pages ?? []);
  const email = c.contact?.support_email;
  const social = Object.entries(c.footer.social ?? {}).filter(([, v]) => v);
  const year = new Date().getFullYear();
  const nodes = c.ecosystem.nodes.slice(0, 8);
  return (
    <div className={`lp${h.image ? " lp-fixed" : ""}`}>
      {/* Fixed photo behind the whole page (stays put while content scrolls; works on iOS, unlike background-attachment: fixed). */}
      {h.image && <div className="lp-bg" aria-hidden="true"><img src={h.image} alt="" fetchPriority="high" decoding="async"
        {...(h.image === "/brand/hero-live-events.webp" ? { srcSet: "/brand/hero-live-events-1000.webp 1000w, /brand/hero-live-events.webp 1672w", sizes: "100vw" } : {})} /></div>}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800;900&display=swap" precedence="default" />
      {preview && <div className="lp-preview" role="status">Preview of the draft. Visitors still see the published version.</div>}
      {c.banner.show && c.banner.text && <div className="lp-banner">{c.banner.text}{c.banner.link && <> <a href={c.banner.link}>{c.banner.link_label || "Learn more"}</a></>}</div>}

      <header className="lp-hero">
        {h.image ? (h.image_alt ? <span className="lp-sr">{h.image_alt}</span> : null) : <><div className="lp-stage" aria-hidden="true"><i /><i /><i /><i /><b /></div><div className="lp-hero-shade" aria-hidden="true" /></>}
        <nav className="lp-top" aria-label="Site">
          <a href="/" className="lp-logo-link"><img src="/brand/logo-watermark-white.png" alt="MyAVSpace" className="lp-logo-sm" /></a>
          <div className="lp-top-links"><a href="#explore">Explore</a><a href="/login" className="lp-btn lp-btn-ghost lp-btn-sm">{h.login_label || "LOGIN"}</a></div>
        </nav>
        <div className="lp-hero-in">
          <div className="lp-hero-copy">
            <img src="/brand/logo-watermark-white.png" alt="MyAVSpace, MAVS Ventures" className="lp-logo" />
            <h1 className="lp-h1"><span>{h.title1}</span><span className="lp-purple">{h.title2}</span></h1>
            <p className="lp-tagline">{h.tagline}</p>
            <p className="lp-lead">{h.body}</p>
            <div className="lp-ctas">
              <a href="/signup" className="lp-btn lp-btn-pri" data-testid="lp-join">{h.join_label || "JOIN MAVS"}</a>
              <a href="/login" className="lp-btn lp-btn-ghost" data-testid="lp-login">{h.login_label || "LOGIN"}</a>
            </div>
          </div>
          {h.show_phones && <div className="lp-phones" aria-label="Example MyAVSpace screens">
            <div className="lp-phone lp-phone-a"><div className="lp-screen">
              {h.phone1_image ? <img src={h.phone1_image} alt="MyAVSpace marketplace on a phone" /> : <>
                <div className="ph-top"><img src="/brand/logo-watermark-white.png" alt="" /><span className="ph-dot" /></div>
                <div className="ph-search"><Icon name="search" size={14} />Search companies, crew, gear…</div>
                <p className="ph-h">Marketplace</p>
                <div className="ph-grid">{[["store", "Companies"], ["users", "Professionals"], ["speaker", "Equipment Rental"], ["sparkles", "Services"], ["briefcase", "Jobs & Gigs"], ["building", "B2B Marketplace"]].map(([i, l]) =>
                  <div key={l} className="ph-tile"><Icon name={i} size={20} /><span>{l}</span></div>)}</div>
                <p className="ph-h">Near you</p>
                <div className="ph-row"><span className="ph-chip">Audio</span><span className="ph-chip">Video</span><span className="ph-chip">Lighting</span></div>
              </>}
            </div></div>
            <div className="lp-phone lp-phone-b"><div className="lp-screen">
              {h.phone2_image ? <img src={h.phone2_image} alt="Searching AV production companies on a phone" /> : <>
                <p className="ph-title">AV Production Companies</p>
                <div className="ph-search"><Icon name="search" size={14} />Company name</div>
                <div className="ph-loc"><Icon name="pin" size={13} />Your city</div>
                <div className="ph-row"><span className="ph-chip on">Audio</span><span className="ph-chip">Video</span><span className="ph-chip">Lighting</span><span className="ph-chip">LED</span></div>
                {["Audio · Video", "Lighting · LED walls", "Staging · Rigging"].map((s, i) => <div key={i} className="ph-card">
                  <div className={`ph-img ph-img-${i}`} aria-hidden="true" />
                  <div className="ph-card-body"><b>Example company</b><span>{s}</span><span className="ph-rate"><Icon name="star" size={11} />Reviews coming soon</span></div>
                  <span className="ph-save" aria-hidden="true"><Icon name="bookmark" size={15} /></span></div>)}
              </>}
            </div></div>
            <p className="lp-phones-note">Example screens</p>
          </div>}
        </div>
      </header>

      {c.explore.show && <section id="explore" className="lp-sec" aria-labelledby="lp-explore">
        <div className="lp-wrap">
          <h2 id="lp-explore" className="lp-h2">{c.explore.title}</h2>
          <p className="lp-sub">{c.explore.subtitle}</p>
          <ul className="lp-cats">{cats.map((x) => {
            const inner = <>
              {x.image ? <img src={x.image} alt={x.image_alt || ""} loading="lazy" className="lp-cat-img" /> : <span className={`lp-cat-fill lp-fill-${x.key}`} aria-hidden="true" />}
              <span className="lp-cat-shade" aria-hidden="true" />
              <span className="lp-cat-body"><span className="lp-cat-ico"><Icon name={x.icon} size={22} /></span><b>{x.title}</b><span className="lp-cat-desc">{x.desc}</span>
                {!x.link && <span className="lp-soon">Coming soon</span>}</span></>;
            return <li key={x.key}>{x.link ? <a href={x.link} className="lp-cat" data-testid="lp-cat">{inner}</a> : <div className="lp-cat lp-cat-off" data-testid="lp-cat">{inner}</div>}</li>;
          })}</ul>
        </div>
      </section>}

      {(c.ecosystem.show || c.join.show) && <section className="lp-sec lp-eco-sec" aria-labelledby="lp-join">
        <div className="lp-wrap lp-two">
          {c.ecosystem.show && <figure className="lp-eco">
            <svg viewBox="0 0 640 640" role="img" aria-label={`MyAVSpace connects ${nodes.join(", ")} in one network`}>
              <defs><radialGradient id="lpglow"><stop offset="0" stopColor="#8208C9" stopOpacity=".55" /><stop offset="1" stopColor="#8208C9" stopOpacity="0" /></radialGradient></defs>
              <circle cx="320" cy="320" r="190" fill="url(#lpglow)" />
              {nodes.map((n, i) => { const a = (i / nodes.length) * Math.PI * 2 - Math.PI / 2; const x = 320 + Math.cos(a) * 232; const y = 320 + Math.sin(a) * 232;
                return <g key={n}>
                  <line x1={320 + Math.cos(a) * 92} y1={320 + Math.sin(a) * 92} x2={x - Math.cos(a) * 40} y2={y - Math.sin(a) * 40} className="lp-eco-line" />
                  <circle cx={x} cy={y} r="38" className="lp-eco-node" />
                  <svg x={x - 15} y={y - 15} width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#c77dff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: iconPaths(NODE_ICONS[i] ?? "sparkles") }} />
                  <text x={x} y={y + (Math.sin(a) > 0.3 ? 62 : -50)} textAnchor="middle" className="lp-eco-label">{n}</text></g>; })}
              <circle cx="320" cy="320" r="88" className="lp-eco-core" />
              <image href="/brand/logo-watermark-white.png" x="252" y="285" width="136" height="70" />
            </svg>
          </figure>}
          {c.join.show && <div className="lp-join">
            <h2 id="lp-join" className="lp-h2 lp-h2-big"><span>{c.join.title1}</span><span className="lp-purple">{c.join.title2}</span></h2>
            <p className="lp-tagline">{c.join.subtitle}</p>
            <p className="lp-lead">{c.join.body}</p>
            <ul className="lp-benefits">{c.join.benefits.map((b) => <li key={b}><span className="lp-check"><Icon name="check" size={16} strokeWidth={2.5} /></span>{b}</li>)}</ul>
            <a href="/signup" className="lp-btn lp-btn-pri">{c.join.cta_label || "JOIN MAVS"}</a>
          </div>}
        </div>
      </section>}

      {c.strip.show && <section className="lp-strip" aria-label="Live events industry">
        {c.strip.images.map((s, i) => <div key={i} className="lp-strip-cell">
          {s.image ? <img src={s.image} alt={s.alt || s.label} loading="lazy" /> : <span className={`lp-strip-fill lp-sf-${i % 6}`} aria-hidden="true"><Icon name={STRIP_ICONS[i % 6]} size={34} strokeWidth={1.25} /></span>}
          {s.label && <span className="lp-strip-label">{s.label}</span>}</div>)}
      </section>}

      <footer className="lp-foot">
        <div className="lp-wrap lp-foot-in">
          <div className="lp-foot-brand"><img src="/brand/logo-watermark-white.png" alt="MyAVSpace" className="lp-logo-foot" /><p>{c.footer.about}</p>
            {social.length > 0 && <div className="lp-social">{social.map(([k, v]) => <a key={k} href={v} aria-label={k} rel="noopener" target="_blank"><Icon name={k} size={18} /></a>)}</div>}</div>
          <nav className="lp-foot-links" aria-label="Footer">
            <div><b>MyAVSpace</b>{pages.has("about") && <a href="/p/about">About MyAVSpace</a>}<a href="#explore">Explore the Marketplace</a><a href="/plans">Memberships</a>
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
