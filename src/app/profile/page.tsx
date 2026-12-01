import Shell, { Avatar } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveProfile } from "./actions";

export default async function Profile({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const { data: p } = await s.supabase.from("profiles").select("full_name, email, phone, role_title, city, skills, bio, discoverable").eq("id", s.user.id).maybeSingle();
  const org = s.memberships[0]?.orgs;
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
          {!org && <label className="full row small" style={{ gap: 8 }}><input type="hidden" name="disc_field" value="1" />
            <input type="checkbox" name="discoverable" defaultChecked={!!p?.discoverable} data-testid="discoverable" style={{ width: "auto" }} />
            Let production and labor companies find me in Find freelancers (they see your name, role, city, skills and bio, never your phone or email)</label>}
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
    </Shell>
  );
}
