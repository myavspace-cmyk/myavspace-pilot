import { companyStaff } from "@/lib/company-scope";
import { showFreelancerHome } from "@/lib/freelancer-home";
import Link from "next/link";
import Shell, { fmtDate } from "@/app/Shell";
import Flash from "@/app/Flash";
import { requireUser } from "@/lib/session";
import { saveNote } from "./actions";
import { noteVersion } from "@/lib/note-version";

type Show = { event_id: string; name: string; venue: string | null; city: string | null; start_date: string; end_date: string; my_role: string; positions: string | null; my_note: boolean; shared_notes: number };
type Note = { event_id: string; went_well: string | null; improve: string | null; remember: string | null; shared: boolean; updated_at: string | null };
type Shared = { author_name: string; went_well: string | null; improve: string | null; remember: string | null; updated_at: string };
const ROLE: Record<string, string> = { planner: "Planner", production: "Production", labor: "Labor", freelancer: "Crew" };

export default async function History({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const s = await requireUser();
  const free = s.memberships.length === 0;
  const { data: shows, error: showsErr } = await s.supabase.rpc("history_shows");
  const list = (shows ?? []) as Show[];
  // Only the notes for the shows listed, with an exact count: a missing note would show an empty form that overwrites it.
  const ids = list.map((x) => x.event_id);
  const notesQ = ids.length ? await s.supabase.from("show_notes").select("event_id, went_well, improve, remember, shared, updated_at", { count: "exact" }).eq("author", s.user.id).in("event_id", ids)
    : { data: [], error: null, count: 0 };
  const mine = notesQ.data;
  const mineErr = !!notesQ.error || (notesQ.count ?? (mine ?? []).length) > (mine ?? []).length;
  const notes = new Map(((mine ?? []) as Note[]).map((n) => [n.event_id, n]));
  const withShared = list.filter((x) => x.shared_notes > 0);
  const sharedRows = await Promise.all(withShared.map((x) => s.supabase.rpc("shared_show_notes", { p_event: x.event_id })));
  const shared = new Map(withShared.map((x, i) => [x.event_id, (sharedRows[i].data ?? []) as Shared[]]));
  const shareTo = free ? "the labor company that booked you" : s.memberships[0]?.orgs?.name ?? "your company";
  return (
    <Shell name={s.profile?.full_name ?? ""} memberships={s.memberships} isFreelancer={s.isFreelancer} pd={companyStaff(s)} fx={showFreelancerHome(s)} active="/history" title="History">
      <div className="head"><div><h1>History</h1><p className="sub">Past shows and what you learned from each one.</p></div></div>
      <Flash msg={sp.msg} err={sp.err} />
      <div className="sim-note">Notes are private unless you tick &quot;Share&quot;. Shared notes go to {shareTo}.</div>
      {showsErr && <div className="flash err" style={{ marginTop: 16 }} data-testid="load-error">Your past shows couldn&apos;t load. Refresh to try again.</div>}
      {/* If your saved notes can't be read, the forms would look empty and saving would overwrite them, so they're held back. */}
      {!showsErr && mineErr && <div className="flash err" style={{ marginTop: 16 }} data-testid="notes-error">Your saved notes couldn&apos;t load, so editing is paused to avoid overwriting them. Refresh to try again.</div>}
      {!showsErr && list.length === 0 && <div className="empty" style={{ marginTop: 16 }}>No past shows yet. Shows land here the day after they end.</div>}
      {list.map((x) => {
        const n = notes.get(x.event_id);
        return (
          <section key={x.event_id} id={`e-${x.event_id}`} className="box sec" data-testid="history-show" data-name={x.name}>
            <div className="bh"><h2><Link href={`/events/${x.event_id}`}>{x.name}</Link></h2><span className="small mut">{ROLE[x.my_role] ?? x.my_role}</span></div>
            <p className="small mut" style={{ margin: "0 0 10px" }}>{fmtDate(x.start_date)}{x.end_date !== x.start_date ? ` to ${fmtDate(x.end_date)}` : ""}{x.venue ? ` · ${x.venue}` : ""}{x.city ? `, ${x.city}` : ""}{x.positions ? ` · You worked: ${x.positions}` : ""}</p>
            {!mineErr && <details open={!n} data-testid="history-notes">
              <summary className="small"><b>{n ? `Your notes${n.shared ? " (shared)" : " (private)"}` : "Add your notes"}</b></summary>
              <form action={saveNote} className="sec" style={{ display: "grid", gap: 8 }}>
                <input type="hidden" name="event" value={x.event_id} />
                <input type="hidden" name="was" value={noteVersion(n ?? null)} />
                <label className="f">What went well<textarea name="well" rows={2} maxLength={2000} defaultValue={n?.went_well ?? ""} data-testid="note-well" /></label>
                <label className="f">What to do better<textarea name="improve" rows={2} maxLength={2000} defaultValue={n?.improve ?? ""} data-testid="note-improve" /></label>
                <label className="f">Remember for next time (venue, client, gear)<textarea name="remember" rows={2} maxLength={2000} defaultValue={n?.remember ?? ""} data-testid="note-remember" /></label>
                <label className="row small"><input type="checkbox" name="shared" defaultChecked={n?.shared ?? false} data-testid="note-shared" /> Share with {shareTo}</label>
                <div><button className="btn pri" data-testid="note-save">Save notes</button></div>
              </form>
            </details>}
            {(shared.get(x.event_id) ?? []).length > 0 && (
              <div className="sec" data-testid="shared-notes"><b className="small">Shared by your team</b>
                {(shared.get(x.event_id) ?? []).map((o, i) => (
                  <div key={i} className="hrow" data-testid="shared-note" style={{ display: "block" }}>
                    <div className="small"><b>{o.author_name}</b> <span className="mut">· {fmtDate(o.updated_at.slice(0, 10))}</span></div>
                    {o.went_well && <div className="small">Went well: {o.went_well}</div>}
                    {o.improve && <div className="small">Do better: {o.improve}</div>}
                    {o.remember && <div className="small">Remember: {o.remember}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </Shell>
  );
}
