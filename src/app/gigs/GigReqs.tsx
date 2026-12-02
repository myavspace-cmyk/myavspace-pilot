import { LEVEL_LABEL } from "@/lib/positions";

export type GigReq = { gig_id: string; position_id: string | null; overview: string | null; qualification_note: string | null; qualification_required: boolean;
  min_level: string | null; assignment_type: string | null; room: string | null; extra: string | null; skills: string[]; certs: string[] };
const ASSIGN: Record<string, string> = { load_in: "Load-in", setup: "Setup", rehearsal: "Rehearsal", show: "Show", standby: "Standby", strike: "Load-out / Strike", prep: "Equipment preparation" };

// Master-directory responsibilities and requirements for one gig. Renders nothing for older free-text positions.
export default function GigReqs({ r }: { r: GigReq | undefined }) {
  if (!r?.position_id) return null;
  const items = [
    r.assignment_type && `Assignment: ${ASSIGN[r.assignment_type] ?? r.assignment_type}`,
    r.room && `Room: ${r.room}`,
    r.min_level && `Minimum level: ${LEVEL_LABEL[r.min_level]}`,
    r.skills.length > 0 && `Specializations: ${r.skills.join(", ")}`,
    r.certs.length > 0 && `Certifications: ${r.certs.join(", ")}`,
  ].filter(Boolean) as string[];
  return (
    <details className="small req-detail" data-testid="gig-reqs">
      <summary>Responsibilities and requirements{r.qualification_required ? " · verified certification required" : ""}</summary>
      {r.overview && <p style={{ margin: "6px 0" }}>{r.overview}</p>}
      {r.extra && <p style={{ margin: "6px 0" }}><b>For this assignment:</b> {r.extra}</p>}
      {(items.length > 0 || r.qualification_note) && <ul className="req-list">{items.map((t) => <li key={t}>{t}</li>)}
        {r.qualification_note && <li>{r.qualification_note} Only verified certifications count.</li>}</ul>}
    </details>
  );
}
