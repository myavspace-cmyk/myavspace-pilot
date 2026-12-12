// Pure rules for the freelancer dashboard (Issue #12 / PR #14), kept here so they match Schedule and Quiz and can be tested.

// Who gets the freelancer dashboard: independent freelancers only, meaning on a labor roster with no company membership.
// Dual-role accounts (roster + any company membership) keep the shared home, which covers their company work;
// their freelance work stays in Schedule, Invoices and Gigs. If the membership lookup failed we can't tell, so
// fall back to the shared home rather than hide company work.
export function showFreelancerHome(s: { isFreelancer: boolean; memberships: unknown[]; membershipsError?: boolean }) {
  return s.isFreelancer && !s.membershipsError && s.memberships.length === 0;
}

type Req = { call_time: string; hours: number };
type OfferCall = { call_time: string | null; hours: number | null; location: string | null; change_pending: boolean };
export type CallChange = { prev_call: string | null; prev_hours: number | null; prev_location: string | null;
  new_call: string | null; new_hours: number | null; new_location: string | null; reason: string | null };

// The call the freelancer has agreed to. While a call change is pending, change_call() has already written the REVISED
// call into offers.call_time/hours/location, so the agreed call is the change's prev_* values (what Schedule shows as
// "You confirmed"). If the change row can't be read, the agreed time is unknown: return null time rather than show the
// unanswered revision as confirmed.
export function effectiveCall(o: OfferCall, r: Req, change: CallChange | null) {
  if (o.change_pending) {
    if (change) return { time: change.prev_call, hours: change.prev_hours != null ? Number(change.prev_hours) : null, location: change.prev_location, known: true };
    return { time: null, hours: null, location: null, known: false };
  }
  return { time: o.call_time ?? r.call_time, hours: Number(o.hours ?? r.hours), location: o.location, known: true };
}

// Quiz actions, matching the Quiz page: Study always; Take quiz unless passed or waiting for a retry; Get evaluated unless evaluated.
export type QuizRow = { position_id: string; acronym: string; questions: number; passed_at: string | null; next_try: string | null;
  last_at: string | null; evaluated_at: string | null };
export function quizActions(q: QuizRow) {
  return {
    study: `/quiz/${q.position_id}/study`,
    take: !q.passed_at && !q.next_try && q.questions > 0 ? { href: `/quiz/${q.position_id}`, label: q.last_at ? "Try again" : "Take quiz" } : null,
    retryOn: !q.passed_at && q.next_try ? q.next_try : null,
    evaluate: !q.evaluated_at ? `/quiz/${q.position_id}/evaluate` : null,
    status: q.evaluated_at ? "Evaluated" : q.passed_at ? "Quiz passed" : "Self-reported",
  };
}
