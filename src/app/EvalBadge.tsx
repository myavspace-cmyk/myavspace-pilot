import type { PersonPro } from "@/lib/positions";

// Skills status next to a technician's name: hands-on evaluation ranks above the online quiz.
export default function EvalBadge({ pro }: { pro: PersonPro | undefined }) {
  const e = pro?.evaluated ?? [];
  const v = pro?.verified ?? [];
  if (!e.length && !v.length)
    return <span className="chip amber" data-testid="eval-badge" title="Hasn't passed a MyAVSpace skills quiz yet">Not yet evaluated</span>;
  return <>
    {e.length > 0 && <span className="chip purple" data-testid="eval-badge" title="Passed a hands-on evaluation with a production company">Evaluated {e.join(", ")}</span>}
    {v.length > 0 && <span className="chip green" data-testid="eval-badge" title="Passed the MyAVSpace online skills quiz">Verified {v.join(", ")}</span>}
  </>;
}
