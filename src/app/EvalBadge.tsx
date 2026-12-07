import type { PersonPro } from "@/lib/positions";

// Skills status next to a technician's name: hands-on evaluation ranks above the online quiz; gear quiz and
// "I can run this" gear show alongside.
export default function EvalBadge({ pro }: { pro: PersonPro | undefined }) {
  const e = pro?.evaluated ?? [];
  const v = pro?.verified ?? [];
  const g = pro?.gear ?? [];
  const runs = pro?.runs ?? [];
  return <>
    {!e.length && !v.length && !g.length && <span className="chip amber" data-testid="eval-badge" title="Hasn't passed a MyAVSpace skills quiz yet">Not yet evaluated</span>}
    {e.length > 0 && <span className="chip purple" data-testid="eval-badge" title="Passed a hands-on evaluation with a production company">Evaluated {e.join(", ")}</span>}
    {v.length > 0 && <span className="chip green" data-testid="eval-badge" title="Passed the MyAVSpace online skills quiz">Verified {v.join(", ")}</span>}
    {g.length > 0 && <span className="chip blue" data-testid="gear-badge" title="Passed the MyAVSpace gear quiz">Gear {g.join(", ")}</span>}
    {runs.length > 0 && <span className="small mut" style={{ display: "block", marginTop: 2 }} data-testid="runs">Runs: {runs.slice(0, 6).join(", ")}{runs.length > 6 ? ` +${runs.length - 6}` : ""}</span>}
  </>;
}
