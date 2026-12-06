import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveProfile } from "./actions";
import PositionPicker, { type Dept, type Mine, type Pos } from "./PositionPicker";
import { addCertification, removeCertification, saveSkills } from "./positions-actions";

const CERT_ST: Record<string, [string, string]> = { self_reported: ["Self-reported", ""], verified: ["Verified", "green"], rejected: ["Not accepted", "red"] };

export default async function Profile({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: p } = await s.supabase.from("profiles").select("full_name, email, phone, role_title, city, skills, bio, discoverable").eq("id", s.user.id).maybeSingle();
  const org = s.memberships[0]?.orgs;
  // Professional positions apply to freelancers and internal staff (production and labor companies), not event planners.
  const showPositions = !org || org.kind !== "planner";
  const [{ data: depts }, { data: positions }, { data: mine }, { data: skills }, { data: mySkills }, { data: catalog }, { data: certs }] = showPositions ? await Promise.all([
    s.supabase.from("av_departments").select("id, name").eq("active", true).order("display_order"),
    s.supabase.from("av_positions").select("id, department_id, title, acronym, overview, aliases, active, qualification_note").order("display_order"),
    s.supabase.from("user_positions").select("position_id, level, years, is_preferred").eq("user_id", s.user.id).is("removed_at", null),
    s.supabase.from("av_skills").select("id, name, category, active").order("display_order"),
    s.supabase.from("user_skills").select("skill_id").eq("user_id", s.user.id).is("removed_at", null),
    s.supabase.from("av_certifications").select("id, name, issuer, safety_sensitive").eq("active", true).order("name"),
    s.supabase.from("user_certifications").select("id, name, issuer, issued_on, expires_on, status, document_path").eq("user_id", s.user.id).is("removed_at", null).order("created_at"),
  ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];
  type Sk = { id: string; name: string; category: string; active: boolean };
  const mineRows = (mine ?? []) as (Mine & { is_preferred: boolean })[];
  const have = new Set((mySkills ?? []).map((x) => x.skill_id as string));
  const skillCats = [...new Set(((skills ?? []) as Sk[]).map((k) => k.category))];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Shell name={p?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} active="/profile" title="Profile">
      <div className="head"><div><h1>Profile</h1><p className="sub">{org ? `${org.name}` : s.freelancerOf.length ? `On the crew list of ${s.freelancerOf.map((x) => x.orgs?.name).join(", ")}` : ""}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="grid g2">
        <form action={saveProfile} className="box form">
          <label className="f">Full name<input name="full_name" required defaultValue={p?.full_name ?? ""} /></label>
          <label className="f">Phone<input name="phone" type="tel" defaultValue={p?.phone ?? ""} placeholder="(312) 555-0100" /></label>
          <label className="f">Role or title<input name="role_title" defaultValue={p?.role_title ?? ""} placeholder="e.g. A1 Audio Engineer" /></label>
          <label className="f">City<input name="city" defaultValue={p?.city ?? ""} placeholder="e.g. Chicago, IL" /></label>
          {!org && <label className="f full">Skills (comma separated)<input name="skills" defaultValue={(p?.skills ?? []).join(", ")} placeholder="A1 mixing, RF coordination" /></label>}
          {!org && <label className="f full">Short bio<textarea name="bio" rows={3} defaultValue={p?.bio ?? ""} maxLength={600} /></label>}
          {!!org && <><input type="hidden" name="skills" value={(p?.skills ?? []).join(", ")} /><input type="hidden" name="bio" value={p?.bio ?? ""} /></>}
          {!org && <label className="full small" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="hidden" name="disc_field" value="1" />
            <input type="checkbox" name="discoverable" defaultChecked={!!p?.discoverable} data-testid="discoverable" style={{ width: "auto", flex: "none", marginTop: 2 }} />
            <span>Let production and labor companies find me in Find freelancers (they see your name, role, city, skills and bio, never your phone or email)</span></label>}
          <div className="full"><button className="btn pri" data-testid="save-profile">Save profile</button></div>
        </form>
        <div className="box" style={{ alignSelf: "start" }}>
          <div className="row"><Avatar name={p?.full_name ?? "?"} /><div><b>{p?.full_name}</b><div className="small mut">{p?.email}</div></div></div>
          <p className="small mut" style={{ marginTop: 12 }}>{s.isFreelancer
            ? "Your phone shows to the production and labor leads on shows you're booked on, so they can reach you on show day. Planners don't see it."
            : "Your phone shows to people in your company."}</p>
          <p className="small mut" style={{ marginTop: 8 }}>Your sign-in email can't be changed here.</p>
        </div>
      </div>
      {showPositions && <>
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
          <div className="bh"><h2>Certifications &amp; qualifications</h2></div>
          <p className="small mut" style={{ margin: "0 0 8px" }}>Everything you add starts as self-reported. Your company or labor provider admin, or the MyAVSpace team, can verify it. Positions marked as requiring a qualification need a verified one before you can be booked for them. Documents are private to you and those reviewers.</p>
          {(certs ?? []).length === 0 ? <div className="small mut">No certifications yet.</div> : (
            <div className="list">{(certs ?? []).map((c) => {
              const st = CERT_ST[c.status as string] ?? [c.status, ""]; const expired = c.expires_on && c.expires_on < today;
              return (
                <div key={c.id} className="hrow" data-testid="cert-row" data-name={c.name}>
                  <span><b>{c.name}</b><div className="small mut">{[c.issuer, c.issued_on && `Issued ${c.issued_on}`, c.expires_on && `${expired ? "Expired" : "Expires"} ${c.expires_on}`, c.document_path && "Document on file"].filter(Boolean).join(" · ")}</div></span>
                  <span className="row" style={{ gap: 8 }}><span className={`chip ${expired ? "red" : st[1]}`} data-testid="cert-status">{expired ? "Expired" : st[0]}</span>
                    <form action={removeCertification}><input type="hidden" name="id" value={c.id} /><button className="btn sm ghost">Remove</button></form></span>
                </div>
              );
            })}</div>
          )}
          <form action={addCertification} className="form sec" data-testid="cert-add" style={{ marginTop: 10 }}>
            <label className="f">Certification<select name="cert" data-testid="cert-pick"><option value="">Other (type the name)</option>
              {(catalog ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}{c.safety_sensitive ? " (safety)" : ""}</option>)}</select></label>
            <label className="f">Name, if Other<input name="name" maxLength={120} placeholder="e.g. Dante Level 3" data-testid="cert-name" /></label>
            <label className="f">Issuing organization<input name="issuer" maxLength={120} data-testid="cert-issuer" /></label>
            <label className="f">Issue date<input name="issued" type="date" data-testid="cert-issued" /></label>
            <label className="f">Expiration date<input name="expires" type="date" data-testid="cert-expires" /></label>
            <label className="f">Supporting document (PDF or image, 4 MB max)<input name="doc" type="file" accept="application/pdf,image/*" data-testid="cert-doc" /></label>
            <div className="full"><button className="btn" data-testid="cert-save">Add certification</button></div>
          </form>
        </section>
      </>}
    </Shell>
  );
}
