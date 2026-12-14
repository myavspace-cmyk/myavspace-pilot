import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import LucideIcon from "@/app/LucideIcon";
import { toggleCanRun } from "@/app/quiz/gear-actions";

type Gear = { id: string; brand: string; model: string; category: string; description: string | null; tips: string | null; manual_url: string | null; photo_path: string | null; can_run: boolean };
type St = { position_id: string; items: number; questions: number; passed_at: string | null; last_score: number | null; last_total: number | null; next_try: string | null; can_run: number };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";

export default async function GearList({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireUser();
  const [{ data: pos }, { data: gl }, { data: gs }] = await Promise.all([
    s.supabase.from("av_positions").select("acronym, title").eq("id", id).maybeSingle(),
    s.supabase.rpc("gear_list", { p_position: id }),
    s.supabase.rpc("gear_status"),
  ]);
  const gear = (gl ?? []) as Gear[];
  const st = ((gs ?? []) as St[]).find((x) => x.position_id === id);
  const photo = (p: string) => s.supabase.storage.from("gear-photos").getPublicUrl(p).data.publicUrl;
  const cats = [...new Set(gear.map((g) => g.category))];
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} fx={showFreelancerHome(s)} pd={companyStaff(s)} active="/quiz" title="Gear list">
      <div className="head"><div><h1>{pos ? `${pos.acronym} gear` : "Gear"}</h1>
        <p className="sub"><Link href="/quiz">← All quizzes</Link>{pos ? ` · ${pos.title}` : ""}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <section className="box sec">
        <div className="gr-head">
          <div><b>Know your gear</b><div className="small mut">Read up on the gear {pos?.acronym ?? "this position"} runs, tick what you can run (companies see it), then take the gear quiz for a Gear badge.</div></div>
          <div className="qz-acts">
            {st?.passed_at ? <span className="qz-btn done"><LucideIcon name="circle-check" />Gear quiz passed</span>
              : st?.next_try ? <span className="qz-btn wait"><LucideIcon name="clock" />Retry {when(st.next_try)}</span>
              : (st?.questions ?? 0) >= 5 ? <Link className="qz-btn pri" href={`/quiz/${id}/gear/quiz`} data-testid="gear-quiz-take"><LucideIcon name="play" />{st?.last_total ? "Try gear quiz again" : "Take gear quiz"}</Link>
              : <span className="qz-btn wait">Gear quiz coming soon</span>}
          </div>
        </div>
      </section>
      {gear.length === 0 ? <div className="empty">No gear listed for this position yet.</div> : cats.map((c) => (
        <section key={c} className="sec">
          <div className="bh"><h2>{c}</h2></div>
          <div className="gr-grid">{gear.filter((g) => g.category === c).map((g) => (
            <article key={g.id} id={`g-${g.id}`} className="box gr-card" data-testid="gear-item">
              {g.photo_path ? <img className="gr-photo" src={photo(g.photo_path)} alt={`${g.brand} ${g.model}`} loading="lazy" />
                : <div className="gr-photo gr-ph"><LucideIcon name="package" size={30} /></div>}
              <div className="gr-body">
                <div className="qz-name">{g.brand} {g.model}</div>
                {g.description && <p className="small" style={{ margin: "4px 0 0" }}>{g.description}</p>}
                {g.tips && <p className="small study-tip" style={{ margin: "8px 0 0" }}><b>Tip:</b> {g.tips}</p>}
                <div className="row" style={{ gap: 8, marginTop: 10 }}>
                  <form action={toggleCanRun}><input type="hidden" name="gear" value={g.id} /><input type="hidden" name="position" value={id} /><input type="hidden" name="on" value={g.can_run ? "0" : "1"} />
                    <button className={`qz-btn ${g.can_run ? "done" : ""}`} style={{ height: 38, cursor: "pointer" }} data-testid="gear-canrun">
                      <LucideIcon name={g.can_run ? "circle-check" : "wrench"} size={16} />{g.can_run ? "I can run this" : "I can run this?"}</button></form>
                  {g.manual_url && <a className="small" href={g.manual_url} target="_blank" rel="noopener noreferrer">Manual <LucideIcon name="external-link" size={13} /></a>}
                </div>
              </div>
            </article>))}</div>
        </section>))}
    </Shell>
  );
}
