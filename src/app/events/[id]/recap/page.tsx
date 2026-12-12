import { isProductionMember } from "@/lib/production-home";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell, { fmtDate, money } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveNote } from "@/app/history/actions";
import { saveCrewReview } from "@/app/pro/actions";
import { SCORE } from "@/lib/pro";
import { noteVersion, type NoteFields } from "@/lib/note-version";

// Show recap: the numbers for a finished show, plus notes for next time (yours and your company's shared notes).
type Recap = { crew_people: number; shifts: number; hours_approved: number; hours_waiting: number; late_checkins: number; gear_units: number; gear_returned: number;
  gear_damaged: number; damaged_items: string | null; rentals_count: number; rentals_total: number; labor_invoiced: number; quote_total: number | null };
type Shared = { author_name: string; went_well: string | null; improve: string | null; remember: string | null };

export default async function RecapPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await requireUser();
  const sb = s.supabase;
  const [{ data: ev }, { data: today }, recap, { data: mine, error: mineErr }, { data: shared }] = await Promise.all([
    sb.from("events").select("id, name, venue, city, start_date, end_date").eq("id", id).maybeSingle(),
    sb.rpc("pilot_today"),
    sb.rpc("show_recap", { p_event: id }),
    sb.from("show_notes").select("went_well, improve, remember, shared").eq("event_id", id).eq("author", s.user.id).maybeSingle(),
    sb.rpc("shared_show_notes", { p_event: id }),
  ]);
  const { data: cands } = await sb.rpc("crew_review_candidates", { p_event: id });
  type Cand = { offer_id: string; name: string; position: string; work_date: string; review: Record<string, number | string | null> | null };
  const crew = (cands ?? []) as Cand[];
  if (!ev) notFound();
  const r = (Array.isArray(recap.data) ? recap.data[0] : recap.data) as Recap | undefined;
  const ended = (ev.end_date ?? ev.start_date) < String(today ?? "");
  const sharedList = (shared ?? []) as Shared[];
  const Stat = ({ label, value, testid }: { label: string; value: React.ReactNode; testid?: string }) => (
    <div className="box flat" style={{ padding: 12 }}><div className="small mut">{label}</div><div style={{ fontSize: 20, fontWeight: 700 }} data-testid={testid}>{value}</div></div>);

  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={isProductionMember(s) !== null} active="/history" title={`${ev.name}: recap`}>
      <div className="head"><div>
        <Link href={`/events/${id}`} className="small mut">← {ev.name}</Link>
        <h1 style={{ marginTop: 6 }}>Show recap</h1>
        <p className="sub">{ev.name} · {fmtDate(ev.start_date)}{ev.end_date && ev.end_date !== ev.start_date ? ` – ${fmtDate(ev.end_date)}` : ""} · {[ev.venue, ev.city].filter(Boolean).join(", ")}</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      {r && (
        <section className="box sec" data-testid="recap-stats">
          <div className="bh"><h2>By the numbers</h2>{!ended && <span className="small mut">The show isn&apos;t over yet, so these will change.</span>}</div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
            <Stat label="Crew" value={`${r.crew_people} people`} testid="recap-crew" />
            <Stat label="Shifts" value={r.shifts} />
            <Stat label="Hours approved" value={Number(r.hours_approved)} testid="recap-hours" />
            {r.hours_waiting > 0 && <Stat label="Hours waiting review" value={r.hours_waiting} />}
            <Stat label="Late check-ins" value={r.late_checkins} />
            {r.gear_units > 0 && <Stat label="Gear back" value={`${r.gear_returned} of ${r.gear_units}`} />}
            {r.gear_units > 0 && <Stat label="Gear damaged" value={r.gear_damaged} testid="recap-damaged" />}
            {r.rentals_count > 0 && <Stat label="Rentals" value={`${r.rentals_count} · ${money(r.rentals_total)}`} />}
            {Number(r.labor_invoiced) > 0 && <Stat label="Labor invoiced" value={money(r.labor_invoiced)} />}
            {r.quote_total != null && <Stat label="Approved quotes" value={money(r.quote_total)} />}
          </div>
          {r.damaged_items && <p className="small" style={{ margin: "10px 0 0" }}><b>Damaged:</b> {r.damaged_items}</p>}
        </section>)}

      <div className="grid g2">
        <section className="box" data-testid="recap-my-notes">
          <div className="bh"><h2>Your notes</h2></div>
          {!ended ? <div className="empty">Notes open after the show ends.</div> : mineErr ? <div className="flash err" role="alert" data-testid="notes-error">Your saved notes couldn&apos;t load, so editing is paused to avoid overwriting them. Refresh to try again.</div> : (
            <form action={saveNote} className="form">
              <input type="hidden" name="event" value={id} /><input type="hidden" name="back" value="recap" /><input type="hidden" name="was" value={noteVersion((mine ?? null) as NoteFields)} />
              <label className="f full">What went well<textarea name="well" rows={2} maxLength={2000} defaultValue={mine?.went_well ?? ""} /></label>
              <label className="f full">What to improve<textarea name="improve" rows={2} maxLength={2000} defaultValue={mine?.improve ?? ""} /></label>
              <label className="f full">Remember for next time<textarea name="remember" rows={2} maxLength={2000} defaultValue={mine?.remember ?? ""} placeholder="e.g. Dock B closes at 6 pm. Ask for the freight elevator key." data-testid="recap-remember" /></label>
              <label className="full chk small"><input type="checkbox" name="shared" defaultChecked={!!mine?.shared} /><span>Share with my company. Shared notes show up on the next show at this venue or for this client.</span></label>
              <div className="full"><button className="btn pri" data-testid="recap-save">Save notes</button></div>
            </form>)}
        </section>
        <section className="box" data-testid="recap-shared">
          <div className="bh"><h2>From your team</h2></div>
          {sharedList.length === 0 ? <div className="empty">No shared notes yet.</div> : <div className="list">{sharedList.map((n, i) => (
            <div key={i} className="small" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <b>{n.author_name}</b>
              {n.went_well && <div>Went well: {n.went_well}</div>}
              {n.improve && <div>Improve: {n.improve}</div>}
              {n.remember && <div>Remember: {n.remember}</div>}
            </div>))}</div>}
        </section>
      </div>
      {crew.length > 0 && (
        <section className="box sec" id="crew-reviews" data-testid="crew-reviews">
          <div className="bh"><h2>Rate your crew</h2><span className="small mut">Reviews show on each technician&apos;s profile under your company&apos;s name.</span></div>
          <div className="list">{crew.map((c) => (
            <details key={c.offer_id} className="hrow" style={{ display: "block" }} data-testid="crew-review">
              <summary style={{ cursor: "pointer" }}><b>{c.name}</b> · {c.position} · {c.work_date} {c.review ? <span className="chip green">Reviewed</span> : <span className="chip">Not reviewed</span>}</summary>
              <form action={saveCrewReview} className="form sec" style={{ marginTop: 8 }}>
                <input type="hidden" name="offer" value={c.offer_id} /><input type="hidden" name="event" value={id} />
                {SCORE.map(([k, l]) => (
                  <label key={k} className="f">{l}<select name={k} required defaultValue={c.review ? String(c.review[k]) : ""}>
                    <option value="" disabled>Rate 1–5</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} {["", "Poor", "Fair", "Good", "Very good", "Excellent"][n]}</option>)}</select></label>
                ))}
                <label className="f full">Written feedback (optional)<textarea name="comment" rows={3} maxLength={1500} defaultValue={c.review ? String(c.review.comment ?? "") : ""} /></label>
                <div className="full"><button className="btn pri" data-testid="save-review">{c.review ? "Update review" : "Save review"}</button></div>
              </form>
            </details>))}</div>
        </section>
      )}
    </Shell>
  );
}
