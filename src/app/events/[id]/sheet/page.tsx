import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { fmtDate, fmtTime } from "@/app/Shell";
import PrintButton from "./PrintButton";

type Line = { offer_id: string; crew_name: string; position: string; labor_name: string | null; call_time: string | null; time_in: string | null; time_out: string | null; in_source: string | null; out_source: string | null };

export default async function SheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const { date, scope } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !scope || !/^[0-9a-f-]{36}$/i.test(scope)) notFound();
  const { supabase: sb } = await requireUser();
  const [{ data: ev }, sheet, { data: org }, { data: lead }] = await Promise.all([
    sb.from("events").select("name, venue, city").eq("id", id).maybeSingle(),
    sb.rpc("attendance_sheet", { p_event: id, p_date: date, p_scope: scope }),
    sb.from("orgs").select("name").eq("id", scope).maybeSingle(),
    sb.from("show_leads").select("lead_user").eq("event_id", id).eq("work_date", date).eq("scope_org", scope).maybeSingle(),
  ]);
  if (!ev || sheet.error) notFound();
  const { data: leadP } = lead ? await sb.rpc("checkin_scopes", { p_event: id }) : { data: null };
  const leadName = ((leadP ?? []) as { work_date: string; scope_org: string; lead_name: string | null }[]).find((r) => r.work_date === date && r.scope_org === scope)?.lead_name;
  const lines = (sheet.data ?? []) as Line[];
  const printed = new Date().toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="sheet-page" style={{ maxWidth: 900, margin: "24px auto", padding: "0 16px" }}>
      <style>{`@media print{.noprint{display:none!important} body{background:#fff} .sheet-page{margin:0;max-width:none}} .sheet td,.sheet th{border:1px solid #999;padding:8px 6px;text-align:left;font-size:13px} .sheet{border-collapse:collapse;width:100%} .sheet td.sig{width:28%}`}</style>
      <div className="noprint row" style={{ marginBottom: 16 }}><Link href={`/events/${id}`} className="btn ghost">← Back to show</Link><PrintButton /></div>
      <h1 style={{ marginBottom: 4 }}>Crew sign-in sheet</h1>
      <p data-testid="sheet-head"><b>{ev.name}</b> · {fmtDate(date)} · {[ev.venue, ev.city].filter(Boolean).join(", ")}</p>
      <p className="small">{org?.name} · Lead: {leadName ?? "________________"} · Printed {printed}</p>
      <table className="sheet" style={{ marginTop: 12 }} data-testid="sheet-table">
        <thead><tr><th>Crew</th><th>Position</th><th>Call</th><th>Time in</th><th>Time out</th><th>Signature</th></tr></thead>
        <tbody>{lines.map((l) => (
          <tr key={l.offer_id} data-testid="sheet-row">
            <td><b>{l.crew_name}</b>{l.labor_name ? <div style={{ fontSize: 11, color: "#666" }}>{l.labor_name}</div> : null}</td>
            <td>{l.position}</td><td>{fmtTime(l.call_time)}</td>
            <td>{l.time_in ? fmtTime(l.time_in) : ""}</td><td>{l.time_out ? fmtTime(l.time_out) : ""}</td><td className="sig"></td>
          </tr>
        ))}
        {Array.from({ length: 3 }).map((_, i) => <tr key={`b${i}`}><td>&nbsp;</td><td></td><td></td><td></td><td></td><td className="sig"></td></tr>)}
        </tbody>
      </table>
      <p className="small" style={{ marginTop: 16 }}>Lead signature: ______________________ &nbsp; Date: ____________</p>
      <p className="small mut">Times recorded in the app are filled in. Blank times are written by hand and entered afterward as paper sign-in times.</p>
    </div>
  );
}
