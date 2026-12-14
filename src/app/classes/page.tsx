import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import ReportLink from "@/app/ReportLink";
import AdSlot from "@/app/AdSlot";
import Shell, { fmtDate, fmtTime, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { cancelClass, registerClass, saveClass } from "./actions";

type C = { id: string; org_id: string; org_name: string; title: string; instructor: string | null; provider: string | null; class_date: string; start_time: string; duration: string | null;
  format: string; location: string | null; price: number; seats: number; taken: number; level: string | null; description: string | null; status: string; mine: boolean; can_manage: boolean };

export default async function Classes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const m = s.memberships[0];
  const { data, error: classesErr } = await s.supabase.rpc("list_classes");
  const list = (data ?? []) as C[];
  // Which quiz position each class prepares for (optional), and the positions that have a quiz.
  const [{ data: prep }, { data: quizPos }] = await Promise.all([
    list.length ? s.supabase.from("classes").select("id, av_positions(acronym)").in("id", list.map((c) => c.id)).not("position_id", "is", null) : Promise.resolve({ data: [] }),
    s.supabase.rpc("quiz_overview"),
  ]);
  const prepFor = new Map(((prep ?? []) as unknown as { id: string; av_positions: { acronym: string } | null }[]).map((r) => [r.id, r.av_positions?.acronym]));
  const quizOpts = ((quizPos ?? []) as { position_id: string; acronym: string; title: string }[]);
  const rosters = new Map<string, { full_name: string; role_title: string | null }[]>();
  await Promise.all(list.filter((c) => c.can_manage).map(async (c) => { rosters.set(c.id, ((await s.supabase.rpc("class_roster", { p_class: c.id })).data ?? []) as { full_name: string; role_title: string | null }[]); }));
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/classes" title="Classes">
      <div className="head"><div><h1>Classes</h1><p className="sub">AV training sessions from local and online providers. Payment is handled by the provider; MyAVSpace never charges during the pilot.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <AdSlot placement="classes" />
      {m?.role === "admin" && (
        <details className="box sec"><summary style={{ cursor: "pointer" }} data-testid="new-class"><b>List a class</b></summary>
          <form action={saveClass} className="form" style={{ marginTop: 10 }}>
            <input type="hidden" name="org" value={m.org_id} />
            <label className="f full">Title<input name="title" required maxLength={140} data-testid="class-title" /></label>
            <label className="f">Date<input name="date" type="date" required data-testid="class-date" /></label>
            <label className="f short">Start<input name="time" type="time" required data-testid="class-time" /></label>
            <label className="f short">Length<input name="duration" placeholder="2 hrs" /></label>
            <label className="f">Format<select name="format"><option value="in_person">In person</option><option value="online">Online</option></select></label>
            <label className="f">Where<input name="location" placeholder="Address or webinar" /></label>
            <label className="f">Instructor<input name="instructor" /></label>
            <label className="f">Provider<input name="provider" placeholder={m.orgs.name} /></label>
            <label className="f short">Price $<input name="price" type="number" min="0" step="1" defaultValue={0} /></label>
            <label className="f short">Seats<input name="seats" type="number" min="1" defaultValue={20} data-testid="class-seats" /></label>
            <label className="f">Level<select name="level"><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
            <label className="f">Prepares for quiz<select name="position" defaultValue="" data-testid="class-position"><option value="">None</option>{quizOpts.map((q) => <option key={q.position_id} value={q.position_id}>{q.acronym} · {q.title}</option>)}</select></label>
            <label className="f full">Description<textarea name="description" rows={2} maxLength={1200} /></label>
            <div className="full"><button className="btn pri" data-testid="class-save">List class</button></div>
          </form>
        </details>
      )}
      {classesErr ? <div className="flash err" data-testid="load-error">Classes couldn&apos;t load. Refresh to try again.</div> : list.length === 0 && <div className="empty">No upcoming classes.</div>}
      <div className="cards">{list.map((c) => {
        const full = c.taken >= c.seats && !c.mine;
        const roster = rosters.get(c.id) ?? [];
        return (
          <div key={c.id} className="box gig" data-testid="class" data-title={c.title}>
            <div className="row"><span className={`chip ${c.format === "online" ? "blue" : "green"}`}>{c.format === "online" ? "Online" : "In person"}</span>{c.level && <span className="chip">{c.level}</span>}{prepFor.get(c.id) && <span className="chip blue" data-testid="class-prep">{prepFor.get(c.id)} quiz prep</span>}
              {c.status === "cancelled" && <span className="chip red">Cancelled</span>}<span style={{ marginLeft: "auto" }}><ReportLink type="class" id={c.id} /></span></div>
            <h3 style={{ margin: "8px 0 4px" }}>{c.title}</h3>
            {c.description && <p className="small mut" style={{ margin: 0 }}>{c.description}</p>}
            <div className="kv small" style={{ marginTop: 8 }}>
              <span className="mut">When</span><span>{fmtDate(c.class_date)}, {fmtTime(c.start_time)}{c.duration ? ` · ${c.duration}` : ""}</span>
              <span className="mut">Where</span><span>{c.location ?? "—"}</span>
              <span className="mut">Instructor</span><span>{[c.instructor, c.provider ?? c.org_name].filter(Boolean).join(", ")}</span>
              <span className="mut">Seats</span><span data-testid="class-seats-left">{full ? <span className="chip red">Full</span> : `${c.seats - c.taken} of ${c.seats} left`}</span>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <b>{Number(c.price) ? money(c.price) : "Free"}</b><span style={{ flex: 1 }} />
              {c.status === "open" && !c.can_manage && (c.mine
                ? <><span className="chip green" data-testid="registered">Registered</span><form action={registerClass}><input type="hidden" name="class" value={c.id} /><input type="hidden" name="on" value="0" /><button className="btn sm" data-testid="unregister">Cancel</button></form></>
                : <form action={registerClass}><input type="hidden" name="class" value={c.id} /><input type="hidden" name="on" value="1" /><button className="btn sm pri" disabled={full} data-testid="register">Register</button></form>)}
              {c.can_manage && c.status === "open" && m?.role === "admin" && <form action={cancelClass}><input type="hidden" name="class" value={c.id} /><button className="btn sm" data-testid="cancel-class">Cancel class</button></form>}
            </div>
            {c.can_manage && <p className="small mut" style={{ margin: "8px 0 0" }} data-testid="class-roster">{roster.length ? `Registered: ${roster.map((r) => r.full_name).join(", ")}` : "No one registered yet."}</p>}
          </div>
        );
      })}</div>
    </Shell>
  );
}
