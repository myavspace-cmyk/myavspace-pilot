import type { PersonPro } from "@/lib/positions";

// Skills-quiz status next to a technician's name.
export default function EvalBadge({ pro }: { pro: PersonPro | undefined }) {
  const v = pro?.verified ?? [];
  return v.length
    ? <span className="chip green" data-testid="eval-badge" title="Passed the MyAVSpace skills quiz">Verified {v.join(", ")}</span>
    : <span className="chip amber" data-testid="eval-badge" title="Hasn't passed a MyAVSpace skills quiz yet">Not yet evaluated</span>;
}
