import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import { headers } from "next/headers";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import ProfileView from "@/app/pro/ProfileView";
import type { Pro } from "@/lib/pro";
import PositionPicker, { type Dept, type Mine, type Pos } from "./PositionPicker";
import { addCertification, removeCertification, saveSkills } from "./positions-actions";
import "@/app/pro/pro.css";

const CERT_ST: Record<string, [string, string]> = { self_reported: ["Self-reported", ""], verified: ["Verified", "green"], rejected: ["Not accepted", "red"] };

// My Profile: the technician profile with editing. Event planners keep the plain contact form (no professional positions).
export default async function Profile({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const sb = s.supabase;
  const org = s.memberships[0]?.orgs;
  const { data: slug } = await sb.rpc("pro_my_slug");
  const [{ data: pro }, { data: today }, { data: depts }, { data: positions }, { data: mine }, { data: skills }, { data: mySkills }, { data: catalog }, { data: certs }, { data: ov }] = await Promise.all([
    sb.rpc("pro_profile", { p_slug: String(slug), p_as: "self" }),
    sb.rpc("pilot_today"),
    sb.from("av_departments").select("id, name").eq("active", true).order("display_order"),
    sb.from("av_positions").select("id, department_id, title, acronym, overview, aliases, active, qualification_note").order("display_order"),
    sb.from("user_positions").select("position_id, level, years, is_preferred").eq("user_id", s.user.id).is("removed_at", null),
    sb.from("av_skills").select("id, name, category, active").order("display_order"),
    sb.from("user_skills").select("skill_id").eq("user_id", s.user.id).is("removed_at", null),
    sb.from("av_certifications").select("id, name, issuer, safety_sensitive, category").eq("active", true).order("category").order("name"),
    sb.from("user_certifications").select("id, name, issuer, issued_on, expires_on, status, document_path").eq("user_id", s.user.id).is("removed_at", null).order("created_at"),
    sb.rpc("quiz_overview"),
  ]);
  const { data: me } = await sb.from("profiles").select("discoverable").eq("id", s.user.id).maybeSingle();
  const p = pro as Pro;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  type Sk = { id: string; name: string; category: string; active: boolean };
  const mineRows = (mine ?? []) as (Mine & { is_preferred: boolean })[];
  const have = new Set((mySkills ?? []).map((x) => x.skill_id as string));
  const skillCats = [...new Set(((skills ?? []) as Sk[]).map((k) => k.category))];
  const t = String(today ?? new Date().toISOString().slice(0, 10));
  const quiz = Object.fromEntries(((ov ?? []) as { position_id: string; questions: number; offers: number }[]).map((r) => [r.position_id, { quiz: r.questions > 0, evaluate: r.offers > 0 }]));
  const catGroups = [...new Set(((catalog ?? []) as { category: string }[]).map((c) => c.category))];

  const skillsEditor = (
    <div className="pro-edit-stack">
      <div id="positions" />
      <PositionPicker depts={(depts ?? []) as Dept[]} positions={(positions ?? []) as Pos[]} mine={mineRows} preferred={mineRows.find((m) => m.is_preferred)?.position_id ?? null} />
      <form id="skills" action={saveSkills} className="box sec" data-testid="skills-form">
        <div className="bh"><h2>Equipment &amp; software specializations</h2><span className="chip">{have.size} selected</span></div>
        {skillCats.map((c) => (
          <fieldset key={c} className="pp-skills"><legend className="small mut">{c}</legend>
            {((skills ?? []) as Sk[]).filter((k) => k.category === c && (k.active || have.has(k.id))).map((k) => (
              <label key={k.id} className="pp-skill"><input type="checkbox" name="skill" value={k.id} defaultChecked={have.has(k.id)} data-testid="skill" data-name={k.name} /> {k.name}</label>
            ))}
          </fieldset>
        ))}
        <div style={{ marginTop: 10 }}><button className="btn pri" data-testid="save-skills">Save specializations</button></div>
      </form>
      <section id="certs" className="box sec" data-testid="certs">
        <div className="bh"><h2>Upload certifications</h2></div>
        <p className="small mut" style={{ margin: "0 0 8px" }}>OSHA, forklift, Dante, manufacturer training and other qualifications. Everything you add starts as self-reported until your company or labor provider admin, or the MyAVSpace team, verifies it. Add the expiration date and we&apos;ll remind you 30 days before it runs out. Documents stay private to you and those reviewers.</p>
        {(certs ?? []).length > 0 && <div className="list">{(certs ?? []).map((c) => {
          const st = CERT_ST[c.status as string] ?? [c.status, ""]; const expired = c.expires_on && c.expires_on < t;
          return (
            <div key={c.id} className="hrow" data-testid="cert-row" data-name={c.name}>
              <span><b>{c.name}</b><div className="small mut">{[c.issuer, c.issued_on && `Issued ${c.issued_on}`, c.expires_on && `${expired ? "Expired" : "Expires"} ${c.expires_on}`, c.document_path && "Document on file"].filter(Boolean).join(" · ")}</div></span>
              <span className="row" style={{ gap: 8 }}><span className={`chip ${expired ? "red" : st[1]}`} data-testid="cert-status">{expired ? "Expired" : st[0]}</span>
                <form action={removeCertification}><input type="hidden" name="id" value={c.id} /><button className="btn sm ghost">Remove</button></form></span>
            </div>
          );
        })}</div>}
        <form action={addCertification} className="form sec" data-testid="cert-add" style={{ marginTop: 10 }}>
          <label className="f">Certification<select name="cert" data-testid="cert-pick"><option value="">Other (type the name)</option>
            {catGroups.map((g) => <optgroup key={g} label={g}>{((catalog ?? []) as { id: string; name: string; safety_sensitive: boolean; category: string }[]).filter((c) => c.category === g)
              .map((c) => <option key={c.id} value={c.id}>{c.name}{c.safety_sensitive ? " (safety)" : ""}</option>)}</optgroup>)}</select></label>
          <label className="f">Name, if Other<input name="name" maxLength={120} placeholder="e.g. Dante Level 3" data-testid="cert-name" /></label>
          <label className="f">Issuing organization<input name="issuer" maxLength={120} data-testid="cert-issuer" /></label>
          <label className="f">Issue date<input name="issued" type="date" data-testid="cert-issued" /></label>
          <label className="f">Expiration date<input name="expires" type="date" data-testid="cert-expires" /></label>
          <label className="f">Supporting document (PDF or image, 4 MB max)<input name="doc" type="file" accept="application/pdf,image/*" data-testid="cert-doc" /></label>
          <div className="full"><button className="btn" data-testid="cert-save">Add certification</button></div>
        </form>
      </section>
    </div>
  );

  return (
    <Shell name={p?.name ?? s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/profile" title="My Profile">
      <Flash msg={sp.msg} err={sp.err} />
      {org?.kind === "planner" && <p className="small mut">Event planner accounts show the same profile to the companies you work with; professional positions are optional.</p>}
      {p ? <ProfileView p={p} today={t} initialTab={sp.tab ?? "overview"} edit={{ skillsEditor, quiz,
          companies: s.membershipsError ? undefined : [...new Map([...s.memberships.filter((m) => m.orgs).map((m) => [m.org_id, { id: m.org_id, name: m.orgs.name, kind: m.orgs.kind }] as const),
            ...s.freelancerOf.filter((r) => r.orgs).map((r) => [r.labor_org, { id: r.labor_org, name: r.orgs.name, kind: "labor" }] as const)]).values()],
          canInvoice: showFreelancerHome(s), shareUrl: `${origin}/pro/${p.slug}`, discoverable: !!me?.discoverable }} />
        : <p className="err">Your profile couldn&apos;t load. Refresh the page.</p>}
    </Shell>
  );
}
