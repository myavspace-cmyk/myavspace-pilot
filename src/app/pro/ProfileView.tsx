import PersonSilhouette from "../PersonSilhouette";
import Link from "next/link";
import Ico from "./icons";
import { Editor, ProTabs, TabLink, PictureEditor, ResumeEditor, MediaField, ShareTools } from "./client";
import { saveBasics, setAvailabilityStatus, savePrivacy, saveSlug, saveExperience, deleteExperience, savePortfolio, portfolioAction, markDates } from "./actions";
import { type Pro, type ProItem, AVAIL, CATEGORY, COMPLETION, DAYS, EXP_KIND, REQUIRED, SCORE, SHIFTS, TABS, TRAVEL, coverUrl, DEFAULT_COVER,
  fullDate, headline, mediaUrl, monthYear, place, preferredOf } from "@/lib/pro";
import { LEVEL_LABEL } from "@/lib/positions";

export type ProEdit = {
  skillsEditor: React.ReactNode;              // existing positions / skills / certifications editors
  quiz: Record<string, { quiz: boolean; evaluate: boolean }>;
  shareUrl: string;
  discoverable: boolean;
  companies?: { id: string; name: string; kind: string }[];
  canInvoice?: boolean;
};
export type ProAdmin = { itemControl: (it: ProItem) => React.ReactNode; reviewControl: (id: string) => React.ReactNode };

const TAB_ICON: Record<string, string> = { overview: "home", experience: "briefcase", skills: "shield", portfolio: "image", reviews: "star", availability: "calendar" };

function Card({ icon, title, edit, children, id, className, extra }: { icon: string; title: string; edit?: React.ReactNode; children: React.ReactNode; id?: string; className?: string; extra?: React.ReactNode }) {
  return <section className={`pro-card ${className ?? ""}`} id={id} aria-labelledby={id ? `${id}-h` : undefined}>
    <div className="pro-card-h"><Ico n={icon} size={20} className="pro-ic" /><h2 id={id ? `${id}-h` : undefined}>{title}</h2><span className="pro-sp" />{extra}{edit}</div>
    {children}
  </section>;
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="small mut pro-empty">{children}</p>;
const Check = ({ ok, label }: { ok: boolean; label: string }) => <span className={`pro-st ${ok ? "ok" : ""}`}><Ico n={ok ? "check" : "circle"} size={16} />{label}</span>;

function Media({ it, className }: { it: ProItem; className?: string }) {
  const u = mediaUrl(it.media_path);
  if (!u) return <div className={`pro-thumb none ${className ?? ""}`}><Ico n="image" size={28} /></div>;
  return it.media_kind === "video"
    ? <div className={`pro-thumb ${className ?? ""}`}><video src={u} preload="metadata" muted playsInline controls /><span className="pro-play" aria-hidden><Ico n="play" size={14} /></span></div>
    : <div className={`pro-thumb ${className ?? ""}`}><img src={u} alt={it.title} loading="lazy" /></div>;
}

function iso(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

export default function ProfileView({ p, edit, admin, today, initialTab = "overview" }: { p: Pro; edit?: ProEdit; admin?: ProAdmin; today: string; initialTab?: string }) {
  const own = !!edit;
  const pref = preferredOf(p);
  const head = headline(p);
  const loc = place(p);
  const avail = p.availability?.status ?? null;
  const portfolio = p.portfolio ?? [];
  const featured = [...portfolio].filter((x) => !x.moderated_at).slice(0, 4);
  const verifiedCerts = p.certs.filter((c) => c.status !== "rejected");
  const coreSkills = [...p.positions.map((x) => x.acronym || x.title), ...p.skills.map((s) => s.name)];
  const videoOk = !(p.paid_features ?? []).includes("portfolio_video") || !!p.paid;
  const shareLocked = (p.paid_features ?? []).includes("share_tools") && !p.paid;
  const missing = p.missing_required ?? [];

  // ---------- editors (owner only) ----------
  const basicsForm = (tab: string, fields: "all" | "about" | "area" | "availability") => (
    <form action={saveBasics} className="pro-form">
      <input type="hidden" name="tab" value={tab} />
      {fields === "all" && <>
        <label className="f">Full name<input name="full_name" required defaultValue={p.name} maxLength={80} /></label>
        <label className="f">Title shown if no preferred position<input name="role_title" defaultValue={p.role_title ?? ""} maxLength={80} placeholder="e.g. A1 Audio Engineer" /></label>
        <label className="f">City<input name="city" defaultValue={p.city ?? ""} maxLength={60} placeholder="e.g. Newark" /></label>
        <label className="f">State<input name="state" defaultValue={p.state ?? ""} maxLength={40} placeholder="e.g. NJ" /></label>
        <label className="f">Years in the industry<input name="years_experience" type="number" min={0} max={70} defaultValue={p.years ?? ""} /></label>
        <label className="f">Work authorization<select name="work_authorized" defaultValue={p.work_authorized == null ? "" : String(p.work_authorized)}>
          <option value="">Don&apos;t show</option><option value="true">U.S. work authorized</option></select></label>
        <label className="f">Phone<input name="phone" type="tel" defaultValue={p.phone ?? ""} placeholder="(312) 555-0100" /></label>
        <label className="f">Languages (comma separated)<input name="languages" defaultValue={p.languages.join(", ")} placeholder="English, Spanish" /></label>
        <label className="f full">Website (https://)<input name="website" type="url" defaultValue={p.website ?? ""} placeholder="https://" /></label>
        <label className="f">Day rate ($)<input name="day_rate" type="number" min={0} step="1" defaultValue={p.day_rate ?? ""} /></label>
        <label className="f">Hourly rate ($)<input name="hourly_rate" type="number" min={0} step="0.5" defaultValue={p.hourly_rate ?? ""} /></label>
        <p className="small mut full">Your sign-in email can&apos;t be changed here. Choose who sees your email, phone and rates under Share Profile → Privacy.</p>
      </>}
      {fields === "about" && <label className="f full">About me<textarea name="bio" rows={6} maxLength={600} defaultValue={p.bio ?? ""} placeholder="What you do, the shows you work and what crews can count on you for." /></label>}
      {fields === "area" && <>
        <label className="f full">Service areas (comma separated)<input name="service_areas" defaultValue={p.service_areas.join(", ")} placeholder="New York, NJ, PA, CT" /></label>
        <label className="f">Travel<select name="travel_ready" defaultValue={p.travel_ready ?? ""}><option value="">Not set</option>
          {Object.entries(TRAVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Travel radius (miles)<input name="travel_radius_mi" type="number" min={0} max={5000} defaultValue={p.travel_radius ?? ""} /></label>
      </>}
      {fields === "availability" && <>
        <label className="f">Status<select name="availability_status" defaultValue={avail ?? ""}><option value="">Not set</option>
          {Object.entries(AVAIL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Travel<select name="travel_ready" defaultValue={p.travel_ready ?? ""}><option value="">Not set</option>
          {Object.entries(TRAVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Maximum travel distance (miles)<input name="travel_radius_mi" type="number" min={0} max={5000} defaultValue={p.travel_radius ?? ""} /></label>
        <fieldset className="f full pro-checks"><legend>Days you&apos;re usually available</legend><input type="hidden" name="weekdays_field" value="1" />
          {DAYS.map((d, i) => <label key={d}><input type="checkbox" name="weekday" value={i} defaultChecked={(p.avail_weekdays ?? []).includes(i)} /> {d}</label>)}</fieldset>
        <fieldset className="f full pro-checks"><legend>Preferred working hours</legend><input type="hidden" name="shifts_field" value="1" />
          {Object.entries(SHIFTS).map(([k, v]) => <label key={k}><input type="checkbox" name="shift" value={k} defaultChecked={(p.availability?.shifts ?? []).includes(k)} /> {v}</label>)}</fieldset>
      </>}
      <div className="full"><button className="pro-btn pri" data-testid={`save-${fields}`}>Save</button></div>
    </form>
  );

  const shareBox = own && edit && (
    <div className="pro-share-wrap">
      <ShareTools url={edit.shareUrl} slug={p.slug} name={p.name} locked={shareLocked} />
      <h4>Privacy</h4>
      <form action={savePrivacy} className="pro-form" data-testid="privacy-form">
        <label className="f full">Who can see your profile
          <select name="visibility" defaultValue={p.privacy?.visibility ?? "members"} data-testid="visibility">
            <option value="public" disabled={(p.paid_features ?? []).includes("public_link") && !p.paid}>Anyone with the link</option>
            <option value="members">Signed-in MyAVSpace members</option><option value="hidden">Only me</option></select></label>
        {p.visibility_cap && <p className="small pro-warn full"><Ico n="alert" size={15} /> MyAVSpace has limited your profile to {p.visibility_cap === "hidden" ? "only you" : "signed-in members"}. <Link href={`/support/new?kind=appeal&type=user&id=${p.id}`}>Contact support</Link></p>}
        {missing.length > 0 && <p className="small pro-warn full"><Ico n="alert" size={15} /> Add your {missing.map((m) => REQUIRED[m] ?? m).join(", ")} before others can see your profile.</p>}
        <fieldset className="f full pro-checks"><legend>Show on your profile</legend>
          <label><input type="checkbox" name="email" defaultChecked={p.privacy?.email} /> Email (members only)</label>
          <label><input type="checkbox" name="phone" defaultChecked={p.privacy?.phone} /> Phone (members only)</label>
          <label><input type="checkbox" name="rates" defaultChecked={p.privacy?.rates} /> Rates</label>
          <label><input type="checkbox" name="availability" defaultChecked={p.privacy?.availability} /> Availability</label>
          <label><input type="checkbox" name="experience" defaultChecked={p.privacy?.experience} /> Experience &amp; résumé</label>
          <label><input type="checkbox" name="portfolio" defaultChecked={p.privacy?.portfolio} /> Portfolio</label>
          <label><input type="checkbox" name="reviews" defaultChecked={p.privacy?.reviews} /> Reviews</label></fieldset>
        <label className="small full"><input type="hidden" name="disc_field" value="1" /><input type="checkbox" name="discoverable" defaultChecked={edit.discoverable} data-testid="discoverable" /> Let production and labor companies find me in Find freelancers (they see your name, role, city, skills and bio, never your phone or email)</label>
        <p className="small mut full">Visitors who aren&apos;t signed in never see your email or phone. Private calendar notes and show details are never shown to anyone else.</p>
        <div className="full"><button className="pro-btn pri" data-testid="save-privacy">Save privacy</button></div>
      </form>
      <h4>Profile link</h4>
      <form action={saveSlug} className="pro-form"><label className="f">myavspace…/pro/<input name="slug" defaultValue={p.slug} pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" maxLength={40} required /></label>
        <div><button className="pro-btn">Change link</button></div></form>
    </div>
  );

  // ---------- header ----------
  const header = (
    <header className="pro-hero" data-testid="pro-header">
      <img className="pro-cover" src={coverUrl(p)} alt="" style={{ objectPosition: p.cover_pos }} />
      <div className="pro-hero-in">
        <div className="pro-avatar">
          {p.avatar ? <img src={mediaUrl(p.avatar)!} alt={p.name} style={{ objectPosition: p.avatar_pos }} /> : <span className="pro-photo-placeholder"><PersonSilhouette /></span>}
          {avail === "available" && <span className="pro-online" title="Available for work" />}
          {own && <Editor id="photo" title="Profile picture" label="Change profile picture"><PictureEditor kind="avatar" url={mediaUrl(p.avatar)} pos={p.avatar_pos} fallback="/brand-logo/header.png" /></Editor>}
        </div>
        <div className="pro-id">
          <h1 data-testid="pro-name">{p.name}{p.account_verified && <span className="pro-verified" title="Verified account"><Ico n="badge" size={26} /><span className="sr">Verified account</span></span>}</h1>
          {head && <p className="pro-role" data-testid="pro-role">{head}</p>}
          <p className="pro-meta">
            {loc && <span><Ico n="pin" size={18} />{loc}</span>}
            {p.years != null && <span><Ico n="calendar" size={18} />{p.years}+ Years Experience</span>}
          </p>
          <div className="pro-chips">
            {avail && <span className={`pro-pill ${avail}`} data-testid="avail-pill"><i />{AVAIL[avail]}</span>}
            {p.travel_ready && p.travel_ready !== "local_only" && <span className="pro-pill line"><Ico n="plane" size={16} />Travel Ready</span>}
            {p.background_check === "passed" && <span className="pro-pill line"><Ico n="shield" size={16} />Background Verified</span>}
          </div>
        </div>
        {own && <div className="pro-actions">
          <Editor id="edit-profile" title="Edit profile" wide button={<span className="pro-btn ghost-w"><Ico n="pencil" size={17} />Edit Profile</span>}>
            {basicsForm("overview", "all")}
            <h4>Cover photo</h4>
            <PictureEditor kind="cover" url={p.cover_is_default ? null : mediaUrl(p.cover)} pos={p.cover_pos} fallback={coverUrl(p) ?? DEFAULT_COVER} />
          </Editor>
          <Editor id="share" title="Share profile" wide button={<span className="pro-btn pri"><Ico n="share" size={17} />Share Profile</span>}>{shareBox}</Editor>
        </div>}
      </div>
    </header>
  );

  // ---------- overview ----------
  const contactRows = [
    loc && ["pin", loc], p.travel_ready && ["plane", TRAVEL[p.travel_ready]], p.work_authorized && ["file", "U.S. Work Authorized"],
    p.languages.length > 0 && ["globe", p.languages.join(", ")], p.phone && ["phone", p.phone], p.email && ["mail", p.email],
    p.website && ["link", p.website], (p.day_rate || p.hourly_rate) && ["clock", [p.day_rate && `$${Number(p.day_rate).toLocaleString()}/day`, p.hourly_rate && `$${p.hourly_rate}/hr`].filter(Boolean).join(" · ")],
  ].filter(Boolean) as unknown as [string, string][];

  // Use the same completion data as the existing checklist. This is profile progress, not verification.
  const nextStep = p.completion?.items.find((it) => !it.done && !!COMPLETION[it.key]);
  const nextTarget = nextStep ? COMPLETION[nextStep.key] : null;
  const progress = own && p.completion && (
    <section className="pro-progress" aria-label="Profile completion" data-testid="profile-progress">
      <div className="pro-progress-head"><b>Profile completion</b><span>{p.completion.pct}%</span></div>
      <progress max={100} value={p.completion.pct} aria-label="Profile completion" />
      {nextTarget ? <div className="pro-progress-next"><span>Next step</span>
        {["skills", "experience", "portfolio", "availability"].includes(nextTarget[1])
          ? <TabLink tab={nextTarget[1]}>{nextTarget[0]}</TabLink>
          : <a className="pro-link" href={`/profile?tab=overview#${nextTarget[1]}`}>{nextTarget[0]}</a>}
      </div> : <span className="small mut">{p.completion.pct >= 100 ? "Profile complete" : "Review your profile checklist"}</span>}
    </section>
  );

  const completion = own && p.completion && (
    <Card icon="gauge" title="Profile Completion" className="a-completion" id="completion">
      <div className="pro-compl">
        <div className="pro-ring" style={{ "--pct": p.completion.pct } as React.CSSProperties} role="img" aria-label={`Profile ${p.completion.pct}% complete`}><b data-testid="completion-pct">{p.completion.pct}%</b></div>
        <ul className="pro-checklist">{p.completion.items.map((it) => {
          const [label, target] = COMPLETION[it.key] ?? [it.key, "overview"];
          const isTab = ["skills", "experience", "portfolio", "availability"].includes(target);
          return <li key={it.key}><Check ok={it.done} label="" />{it.done ? <span>{label}</span>
            : isTab ? <TabLink tab={target}>{label}</TabLink> : <a href={`#${target}`} className="pro-link">{label}</a>}</li>;
        })}</ul>
      </div>
      <p className="small mut" style={{ margin: "10px 0 0" }}>Completion counts what you&apos;ve filled in. It isn&apos;t a verification: badges come from quizzes, hands-on evaluations and MyAVSpace checks.</p>
    </Card>
  );

  const overview = (
    <>
    <div className="pro-grid">
      <Card icon="user" title="About Me" className="a-about" edit={own && <Editor id="edit-about" title="About me">{basicsForm("overview", "about")}</Editor>}>
        {p.bio ? <p className="pro-bio" data-testid="pro-bio">{p.bio}</p> : <Empty>{own ? "Tell crews and companies what you do." : "No bio yet."}</Empty>}
      </Card>
      <Card icon="briefcase" title="Professional Info" className="a-info" edit={own && <Editor id="edit-info" title="Professional information" wide>{basicsForm("overview", "all")}</Editor>}>
        {contactRows.length ? <ul className="pro-facts">{contactRows.map(([i, t]) => <li key={i + t}><Ico n={i} size={19} className="pro-ic" /><span>{t}</span></li>)}</ul> : <Empty>Nothing added yet.</Empty>}
      </Card>
      <Card icon="layers" title="Core Skills" className="a-skills" edit={own && <TabLink tab="skills" className="pro-pencil"><Ico n="pencil" size={16} /><span className="sr">Edit skills</span></TabLink>}>
        {pref && <p className="small"><b>Preferred position:</b> {pref.acronym !== pref.title ? `${pref.acronym} — ` : ""}{pref.title}</p>}
        {coreSkills.length ? <div className="pro-tags">{coreSkills.slice(0, 16).map((s, i) => <span key={s + i} className="pro-tag">{s}</span>)}</div> : <Empty>No skills added yet.</Empty>}
        {p.positions.filter((x) => !x.is_preferred).length > 0 && <p className="small mut" style={{ marginBottom: 0 }}>Also qualified: {p.positions.filter((x) => !x.is_preferred).map((x) => x.acronym).join(", ")}</p>}
      </Card>
      <Card icon="award" title="Certifications & Verifications" className="a-certs" edit={own && <TabLink tab="skills" className="pro-pencil"><Ico n="pencil" size={16} /><span className="sr">Edit certifications</span></TabLink>}>
        {(() => {
          const rows: [string, boolean, string][] = [
            ...p.positions.filter((x) => x.evaluated).map((x) => [`${x.acronym} hands-on evaluation`, true, "Evaluated"] as [string, boolean, string]),
            ...p.positions.filter((x) => x.verified && !x.evaluated).map((x) => [`${x.acronym} position quiz`, true, "Verified"] as [string, boolean, string]),
            ...verifiedCerts.map((c) => [c.name, c.status === "verified", c.status === "verified" ? "Verified" : "Self-reported"] as [string, boolean, string]),
            ...(p.background_check === "passed" ? [["Background check", true, "Verified"] as [string, boolean, string]] : []),
          ];
          return rows.length ? <ul className="pro-certlist">{rows.slice(0, 7).map(([n, ok, l]) => <li key={n}><span>{n}</span><Check ok={ok} label={l} /></li>)}</ul> : <Empty>None yet.</Empty>;
        })()}
      </Card>
      <Card icon="image" title={`Portfolio (${portfolio.filter((x) => !x.moderated_at).length})`} className="a-port"
        edit={own && <TabLink tab="portfolio" className="pro-pencil"><Ico n="pencil" size={16} /><span className="sr">Edit portfolio</span></TabLink>}
        extra={portfolio.length > 0 && <TabLink tab="portfolio" className="pro-viewall">View All <Ico n="right" size={16} /></TabLink>}>
        {p.portfolio === undefined ? <Empty>Portfolio is private.</Empty> : featured.length ? <div className="pro-strip">{featured.map((it) => <Media key={it.id} it={it} />)}</div> : <Empty>{own ? "Show your best work: add photos or videos of shows you've worked." : "No portfolio yet."}</Empty>}
      </Card>
      <Card icon="calendar" title="Availability" className="a-avail" edit={own && <Editor id="edit-avail" title="Availability" wide>{basicsForm("overview", "availability")}</Editor>}>
        {p.availability?.hidden ? <Empty>Availability is private.</Empty> : <>
          {avail ? <span className={`pro-status ${avail}`} data-testid="avail-status"><i />{avail === "available" ? "Available" : AVAIL[avail]}</span> : <Empty>Not set.</Empty>}
          {own ? <form action={setAvailabilityStatus} className="pro-quick">
              <input type="hidden" name="tab" value="overview" />
              <select name="status" defaultValue={avail ?? ""} aria-label="Availability status">{Object.entries(AVAIL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button className="pro-btn sm">Update</button></form> : null}
          {own ? <TabLink tab="availability" className="pro-btn outline block"><Ico n="calendar" size={17} />Set Availability</TabLink>
            : <TabLink tab="availability" className="pro-btn outline block"><Ico n="calendar" size={17} />See calendar</TabLink>}
        </>}
      </Card>
      <Card icon="pin" title="Service Area" className="a-area" id="area" edit={own && <Editor id="edit-area" title="Service area">{basicsForm("overview", "area")}</Editor>}>
        {p.service_areas.length || p.travel_radius != null || p.travel_ready ? <ul className="pro-facts">
          {p.service_areas.length > 0 && <li><Ico n="pin" size={19} className="pro-ic" /><span>{p.service_areas.join(", ")}</span></li>}
          {p.travel_radius != null && <li><Ico n="move" size={19} className="pro-ic" /><span>Travels up to {p.travel_radius.toLocaleString()} miles</span></li>}
          {p.travel_ready && <li><Ico n="globe" size={19} className="pro-ic" /><span>{p.travel_ready === "national" ? "Open to Nationwide Travel" : TRAVEL[p.travel_ready]}</span></li>}
        </ul> : <Empty>Not set.</Empty>}
      </Card>
      {completion}
    </div>
    {own && edit && <div className="pro-account-grid">
      <Card icon="briefcase" title="My Companies">
        {edit.companies === undefined ? <Empty>Company information is unavailable.</Empty> : edit.companies.length
          ? <ul className="pro-certlist">{edit.companies.map((c) => <li key={c.id}><b>{c.name}</b><span className="small mut">{c.kind === "labor" ? "Labor provider" : c.kind === "production" ? "Production" : "Event planner"}</span></li>)}</ul>
          : <Empty>No company relationships yet. Ask your company administrator for an invitation.</Empty>}
      </Card>
      <Card icon="file" title="Documents &amp; credentials">
        <div className="pro-row wrap"><TabLink tab="experience" className="pro-btn sm">Résumé &amp; experience</TabLink>
          <TabLink tab="skills" className="pro-btn sm">Certifications</TabLink></div>
      </Card>
      <Card icon="settings" title="Account &amp; payments">
        <div className="pro-row wrap">
          {edit.canInvoice && <Link className="pro-btn sm" href="/invoices">Invoices &amp; payment status</Link>}
          <Link className="pro-btn sm" href="/settings">Settings</Link>
          <Link className="pro-btn sm" href="/help">Help &amp; support</Link>
        </div>
      </Card>
    </div>}
    </>
  );

  // ---------- experience ----------
  const expForm = (x?: NonNullable<Pro["experience"]>[number]) => (
    <form action={saveExperience} className="pro-form">
      {x && <input type="hidden" name="id" value={x.id} />}
      <label className="f">Type<select name="kind" defaultValue={x?.kind ?? "employer"}>{Object.entries(EXP_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f">Job title or position<input name="title" required minLength={2} maxLength={120} defaultValue={x?.title ?? ""} placeholder="e.g. A1 Audio Engineer" /></label>
      <label className="f">Employer, production company or show<input name="company" maxLength={120} defaultValue={x?.company ?? ""} /></label>
      <label className="f">Location<input name="location" maxLength={120} defaultValue={x?.location ?? ""} /></label>
      <label className="f">Start<input name="start_on" type="month" defaultValue={x?.start_on?.slice(0, 7) ?? ""} /></label>
      <label className="f">End<input name="end_on" type="month" defaultValue={x?.end_on?.slice(0, 7) ?? ""} /></label>
      <label className="small full"><input type="checkbox" name="current" defaultChecked={x?.current} /> I currently work here</label>
      <label className="f full">Responsibilities and accomplishments<textarea name="description" rows={5} maxLength={2000} defaultValue={x?.description ?? ""} /></label>
      <p className="small mut full">Leave out confidential client names and show details you aren&apos;t allowed to share.</p>
      <div className="full"><button className="pro-btn pri" data-testid="save-experience">{x ? "Save" : "Add experience"}</button></div>
    </form>
  );
  const experience = (
    <div className="pro-cols">
      <Card icon="briefcase" title="Experience" edit={own && <Editor id="add-exp" title="Add experience" wide button={<span className="pro-btn sm pri"><Ico n="plus" size={16} />Add</span>}>{expForm()}</Editor>}>
        {p.experience === undefined ? <Empty>Experience is private.</Empty> : p.experience.length === 0 ? <Empty>{own ? "Add employers, tours, festivals, broadcasts and corporate shows you've worked." : "No experience listed yet."}</Empty> :
          <ol className="pro-timeline" data-testid="timeline">{p.experience.map((x) => (
            <li key={x.id}>
              <div className="pro-tl-dot" aria-hidden />
              <div className="pro-tl-h"><div>
                <b>{x.title}</b>{x.company && <> · {x.company}</>}
                <div className="small mut">{EXP_KIND[x.kind]}{x.location && ` · ${x.location}`} · {x.start_on ? monthYear(x.start_on) : "?"} – {x.current ? "Present" : x.end_on ? monthYear(x.end_on) : "?"}</div>
              </div>
              {own && <span className="pro-row">
                <Editor id={`exp-${x.id}`} title="Edit experience" wide>{expForm(x)}</Editor>
                <form action={deleteExperience}><input type="hidden" name="id" value={x.id} /><button className="pro-pencil" aria-label="Delete experience" title="Delete"><Ico n="trash" size={16} /></button></form>
              </span>}</div>
              {x.description && <p className="pro-pre">{x.description}</p>}
            </li>))}</ol>}
      </Card>
      <Card icon="file" title="Résumé">
        {own ? <ResumeEditor name={p.resume_name ?? null} url={mediaUrl(p.resume)} />
          : p.resume ? <a href={mediaUrl(p.resume)!} target="_blank" rel="noopener" className="pro-btn sm"><Ico n="file" size={16} />{p.resume_name ?? "Résumé (PDF)"}</a> : <Empty>No résumé shared.</Empty>}
      </Card>
    </div>
  );

  // ---------- skills & certifications ----------
  const depts = [...new Map(p.positions.map((x) => [x.department, x.dept_order])).entries()].sort((a, b) => a[1] - b[1]).map((d) => d[0]);
  const certCats = [...new Set(p.certs.map((c) => c.category))];
  const soon = (d: string | null) => !!d && d >= today && d <= iso(new Date(new Date(`${today}T12:00:00`).getTime() + 30 * 864e5));
  const skills = (
    <div className="pro-cols">
      <Card icon="layers" title="Positions by department">
        <p className="small mut" style={{ marginTop: 0 }}><b>Self-reported</b> is what you list. <b className="pro-g">Verified</b> means you passed the MyAVSpace position quiz. <b className="pro-p">Evaluated</b> means you completed an authorized hands-on evaluation.</p>
        {depts.length === 0 ? <Empty>No positions yet.</Empty> : depts.map((d) => (
          <div key={d} className="pro-dept"><h3>{d}</h3>
            <ul className="pro-poslist">{p.positions.filter((x) => x.department === d).map((x) => {
              const q = edit?.quiz[x.position_id];
              return <li key={x.position_id} data-testid="pro-position">
                <div><b>{x.acronym !== x.title ? `${x.acronym} — ` : ""}{x.title}</b>{x.is_preferred && <span className="pro-tag sm">Preferred</span>}
                  <div className="small mut">{[x.level && LEVEL_LABEL[x.level], x.years != null && `${x.years} yrs`].filter(Boolean).join(" · ")}</div></div>
                <div className="pro-row wrap">
                  <span className={`pro-lvl ${x.evaluated ? "ev" : x.verified ? "ok" : ""}`}>{x.evaluated ? "Evaluated" : x.verified ? "Verified" : "Self-reported"}</span>
                  {own && q?.quiz && <Link className="pro-btn xs" href={`/quiz/${x.position_id}/study`}><Ico n="book" size={14} />Study</Link>}
                  {own && q?.quiz && !x.verified && !x.evaluated && <Link className="pro-btn xs" href={`/quiz/${x.position_id}`}><Ico n="play" size={14} />Take Quiz</Link>}
                  {own && q?.evaluate && !x.evaluated && <Link className="pro-btn xs" href={`/quiz/${x.position_id}/evaluate`}><Ico n="clipboard" size={14} />Get Evaluated</Link>}
                </div>
              </li>;
            })}</ul></div>))}
        {p.skills.length > 0 && <><h3 className="pro-sub">Equipment &amp; software</h3><div className="pro-tags">{p.skills.map((s) => <span key={s.name} className="pro-tag">{s.name}</span>)}</div></>}
      </Card>
      <Card icon="award" title="Certifications">
        {p.certs.length === 0 ? <Empty>No certifications yet.</Empty> : certCats.map((c) => (
          <div key={c} className="pro-dept"><h3>{c}</h3><ul className="pro-certlist">{p.certs.filter((x) => x.category === c).map((x) => {
            const expired = !!x.expires_on && x.expires_on < today;
            return <li key={x.id} data-testid="pro-cert"><span><b>{x.name}</b><span className="small mut block">{[x.issuer, x.expires_on && `${expired ? "Expired" : "Expires"} ${fullDate(x.expires_on)}`].filter(Boolean).join(" · ")}</span>
              {own && soon(x.expires_on) && <span className="small pro-warn block"><Ico n="alert" size={14} /> Renews soon: upload the new certificate when you have it.</span>}</span>
              {expired ? <span className="pro-st bad"><Ico n="alert" size={16} />Expired</span> : <Check ok={x.status === "verified"} label={x.status === "verified" ? "Verified" : x.status === "rejected" ? "Not accepted" : "Self-reported"} />}</li>;
          })}</ul></div>))}
        <p className="small mut">Only your company or labor provider admins, or the MyAVSpace team, can verify a certification. You can&apos;t verify your own.</p>
      </Card>
      {own && <div className="pro-full" id="skills-edit">{edit!.skillsEditor}</div>}
    </div>
  );

  // ---------- portfolio ----------
  const itemForm = (it?: ProItem) => (
    <form action={savePortfolio} className="pro-form">
      {it && <input type="hidden" name="id" value={it.id} />}
      <label className="f">Project title<input name="title" required minLength={2} maxLength={120} defaultValue={it?.title ?? ""} /></label>
      <label className="f">Event category<select name="category" defaultValue={it?.category ?? ""}><option value="">—</option>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="f">Positions you worked (comma separated)<input name="positions" defaultValue={it?.positions.join(", ") ?? ""} placeholder="A1, RF Tech" /></label>
      <label className="f">Project date<input name="project_on" type="date" defaultValue={it?.project_on ?? ""} /></label>
      <label className="f full">Equipment used<input name="equipment" maxLength={400} defaultValue={it?.equipment ?? ""} placeholder="DiGiCo SD12, Shure Axient" /></label>
      <label className="f full">Description<textarea name="description" rows={4} maxLength={1500} defaultValue={it?.description ?? ""} /></label>
      <label className="f">Client (optional)<input name="client" maxLength={120} defaultValue={it?.client ?? ""} /></label>
      <label className="small" style={{ alignSelf: "end" }}><input type="checkbox" name="show_client" defaultChecked={it ? !it.hide_client : false} /> Show the client name on my profile</label>
      <label className="f full">External link (https://)<input name="link_url" type="url" defaultValue={it?.link_url ?? ""} placeholder="https://vimeo.com/…" /></label>
      <MediaField path={it?.media_path ?? null} kind={it?.media_kind ?? null} url={mediaUrl(it?.media_path)} allowVideo={videoOk} />
      <div className="full"><button className="pro-btn pri" data-testid="save-portfolio">{it ? "Save project" : "Add project"}</button></div>
    </form>
  );
  const portfolioTab = (
    <Card icon="image" title="Portfolio" edit={own && <Editor id="add-port" title="Add a project" wide button={<span className="pro-btn sm pri"><Ico n="plus" size={16} />Add project</span>}>{itemForm()}</Editor>}>
      {own && !p.paid && <p className="small mut" style={{ marginTop: 0 }}>Free profiles can show up to {p.free_portfolio_limit} projects.</p>}
      {p.portfolio === undefined ? <Empty>Portfolio is private.</Empty> : portfolio.length === 0 ? <Empty>{own ? "Add photos, videos or links from shows you've worked." : "No projects yet."}</Empty> :
        <div className="pro-gallery">{portfolio.map((it, i) => (
          <article key={it.id} className={`pro-item ${it.moderated_at ? "hidden" : ""}`} data-testid="pro-item">
            <Media it={it} />
            <div className="pro-item-b">
              <h3>{it.title}{it.featured && <span className="pro-tag sm">Featured</span>}</h3>
              <p className="small mut">{[it.category && CATEGORY[it.category], it.project_on && fullDate(it.project_on), it.client].filter(Boolean).join(" · ")}</p>
              {it.positions.length > 0 && <p className="small"><b>Positions:</b> {it.positions.join(", ")}</p>}
              {it.equipment && <p className="small"><b>Equipment:</b> {it.equipment}</p>}
              {it.description && <p className="small pro-pre">{it.description}</p>}
              {it.link_url && <a className="small" href={it.link_url} target="_blank" rel="noopener nofollow">View project <Ico n="right" size={13} /></a>}
              {it.moderated_at && <p className="small pro-warn"><Ico n="alert" size={14} /> Hidden by MyAVSpace: {it.moderated_reason}</p>}
              {own && <div className="pro-row wrap pro-item-act">
                <Editor id={`item-${it.id}`} title="Edit project" wide>{itemForm(it)}</Editor>
                {(["feature", "up", "down", "delete"] as const).map((a) => (a === "up" && i === 0) || (a === "down" && i === portfolio.length - 1) ? null : (
                  <form key={a} action={portfolioAction}><input type="hidden" name="id" value={it.id} /><input type="hidden" name="action" value={a === "feature" && it.featured ? "unfeature" : a} />
                    <button className="pro-pencil" title={a === "feature" ? (it.featured ? "Unfeature" : "Feature") : a === "delete" ? "Delete" : a === "up" ? "Move up" : "Move down"}
                      aria-label={a === "feature" ? (it.featured ? "Unfeature" : "Feature") : a === "delete" ? "Delete project" : a === "up" ? "Move up" : "Move down"}>
                      <Ico n={a === "feature" ? "star" : a === "delete" ? "trash" : a} size={16} /></button></form>))}
              </div>}
              {admin?.itemControl(it)}
            </div>
          </article>))}</div>}
    </Card>
  );

  // ---------- reviews ----------
  const r = p.reviews;
  const reviews = r === undefined ? <Card icon="star" title="Reviews"><Empty>Reviews are private.</Empty></Card> : (
    <div className="pro-cols">
      <Card icon="star" title="Ratings">
        <div className="pro-rate-top"><b className="pro-big" data-testid="overall">{r.avg ? r.avg.overall.toFixed(1) : "—"}</b>
          <span className="small mut">{r.count} review{r.count === 1 ? "" : "s"} · {r.completed} completed booking{r.completed === 1 ? "" : "s"}</span></div>
        {r.avg ? <ul className="pro-bars">{SCORE.map(([k, l]) => <li key={k}><span>{l}</span><span className="pro-bar"><i style={{ width: `${(r.avg![k] / 5) * 100}%` }} /></span><b>{r.avg![k].toFixed(1)}</b></li>)}</ul>
          : <Empty>No reviews yet. Production companies and labor providers can review crew after a completed booking.</Empty>}
      </Card>
      <Card icon="user" title="Written feedback">
        {r.items.length === 0 ? <Empty>No written feedback yet.</Empty> : <ul className="pro-reviews">{r.items.map((x) => (
          <li key={x.id}><div className="pro-row"><b>{x.org}</b><span className="pro-stars" aria-label={`${x.overall} out of 5`}>{"★".repeat(Math.round(x.overall))}{"☆".repeat(5 - Math.round(x.overall))}</span><span className="small mut">{fullDate(x.date)}</span></div>
            {x.event && <div className="small mut">{x.event}</div>}
            {x.comment && <p className="pro-pre">{x.comment}</p>}
            {admin?.reviewControl(x.id)}</li>))}</ul>}
      </Card>
    </div>
  );

  // ---------- availability ----------
  const av = p.availability ?? { status: null };
  const marks = new Map((av.dates ?? []).map((d) => [d.d, d]));
  const booked = new Map<string, NonNullable<ProAvail["booked"]>>();
  (av.booked ?? []).forEach((b) => booked.set(b.d, [...(booked.get(b.d) ?? []), b]));
  const conflicts = [...booked.entries()].filter(([d, b]) => marks.get(d)?.kind === "unavailable" || b.length > 1).map(([d]) => d).sort();
  const start = new Date(`${today}T12:00:00`);
  const months = [0, 1, 2].map((k) => new Date(start.getFullYear(), start.getMonth() + k, 1));
  const weekdays = av.weekdays ?? [];
  const availability = av.hidden ? <Card icon="calendar" title="Availability"><Empty>Availability is private.</Empty></Card> : (
    <div className="pro-cols">
      <Card icon="calendar" title="Calendar" className="pro-full"
        edit={own && <Editor id="mark-dates" title="Set availability" wide button={<span className="pro-btn sm pri"><Ico n="calendar" size={16} />Set Availability</span>}>
          <form action={markDates} className="pro-form" data-testid="mark-form">
            <label className="f">From<input type="date" name="from" required min={today} /></label>
            <label className="f">To<input type="date" name="to" min={today} /></label>
            <label className="f">Mark as<select name="kind" defaultValue="available"><option value="available">Available</option><option value="limited">Limited availability</option>
              <option value="unavailable">Unavailable</option><option value="clear">Clear marks</option></select></label>
            <label className="f">Private note (only you see it)<input name="note" maxLength={200} /></label>
            <div className="full"><button className="pro-btn pri" data-testid="save-dates">Save dates</button></div>
          </form>
          <h4>Status, travel and recurring days</h4>{basicsForm("availability", "availability")}
        </Editor>}>
        <div className="pro-legend small"><span className="k available" />Available<span className="k limited" />Limited<span className="k unavailable" />Unavailable<span className="k booked" />Booked{own && <><span className="k conflict" />Conflict</>}</div>
        {own && conflicts.length > 0 && <p className="pro-warn small" data-testid="conflicts"><Ico n="alert" size={15} /> Scheduling conflict on {conflicts.map((d) => fullDate(d)).join(", ")}: you have a confirmed booking on a day marked unavailable, or more than one booking that day.</p>}
        <div className="pro-months">{months.map((m) => {
          const first = m.getDay(); const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
          return <div key={m.toISOString()} className="pro-month"><h3>{m.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h3>
            <div className="pro-cal">{DAYS.map((d) => <span key={d} className="dow">{d[0]}</span>)}
              {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const d = iso(new Date(m.getFullYear(), m.getMonth(), i + 1)); const mk = marks.get(d); const bk = booked.get(d);
                const past = d < today; const usual = weekdays.length === 0 || weekdays.includes(new Date(`${d}T12:00:00`).getDay());
                const cls = conflicts.includes(d) && own ? "conflict" : bk ? "booked" : mk?.kind ?? (!past && !usual ? "off" : "");
                const title = [bk && (own ? bk.map((b) => `${b.event} (${b.position})`).join("; ") : "Booked"), mk && AVAIL[mk.kind], own && mk?.note].filter(Boolean).join(" · ");
                return <span key={d} className={`d ${cls} ${past ? "past" : ""} ${d === today ? "today" : ""}`} title={title || undefined}>{i + 1}</span>;
              })}</div></div>;
        })}</div>
        {weekdays.length > 0 && <p className="small mut">Usually available: {weekdays.map((d) => DAYS[d]).join(", ")}. Days outside these are shaded.</p>}
      </Card>
      <Card icon="clock" title="Preferences">
        <ul className="pro-facts">
          <li><Ico n="check" size={19} className="pro-ic" /><span>{av.status ? AVAIL[av.status] : "Status not set"}</span></li>
          <li><Ico n="plane" size={19} className="pro-ic" /><span>{p.travel_ready ? TRAVEL[p.travel_ready] : "Travel not set"}</span></li>
          {p.travel_radius != null && <li><Ico n="move" size={19} className="pro-ic" /><span>Up to {p.travel_radius.toLocaleString()} miles</span></li>}
          {(av.shifts ?? []).length > 0 && <li><Ico n="clock" size={19} className="pro-ic" /><span>{(av.shifts ?? []).map((s) => SHIFTS[s]).join(", ")}</span></li>}
        </ul>
      </Card>
      {own && <Card icon="briefcase" title="Confirmed bookings">
        {(av.booked ?? []).length === 0 ? <Empty>No confirmed bookings in the next six months.</Empty> :
          <ul className="pro-certlist">{[...(av.booked ?? [])].sort((a, b) => a.d.localeCompare(b.d)).map((b) => <li key={b.d + b.event_id}><span><b>{fullDate(b.d)}</b> · {b.event_id ? <Link href={`/events/${b.event_id}`}>{b.event}</Link> : b.event}</span><span className="small mut">{b.position}</span></li>)}</ul>}
        <p className="small mut">Only you see show names. Others see these days as Booked.</p>
      </Card>}
    </div>
  );

  return (
    <div className="pro" data-viewer={p.viewer}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Merriweather:wght@700;900&display=swap" precedence="default" />
      {header}
      {progress}
      {own && p.moderated && <p className="pro-warn pro-banner"><Ico n="alert" size={16} /> MyAVSpace hid your profile: {p.moderated}. <Link href={`/support/new?kind=appeal&type=user&id=${p.id}`}>Appeal</Link></p>}
      <ProTabs tabs={TABS.map(([k, l]) => [k, l, TAB_ICON[k]] as [string, string, string])} initial={initialTab}
        panels={{ overview, experience, skills, portfolio: portfolioTab, reviews, availability }} />
    </div>
  );
}
type ProAvail = Pro["availability"];
