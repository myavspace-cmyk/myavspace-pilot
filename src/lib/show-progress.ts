// Show progress tracker (Connected Event Engine, slice 1). Pure, read-only rules: it DERIVES where a show stands from
// records the viewer can already read (quotes, change requests, staffing requests, offers, worked hours, gear, invoices)
// and stores nothing. The show's own status (events.status: quoted -> approved -> staffing) is shown as-is; this is not a
// second status system. Each step only uses data that role is allowed to see (row-level security); anything else is
// shown as "handled by" without details.
export type Role = "planner" | "production" | "labor";
export type StepState = "done" | "current" | "todo" | "na";
export type Step = { key: "quote" | "staffing" | "gear" | "showday" | "hours" | "billing"; label: string; state: StepState;
  owner: string | null; detail: string; next: string | null; href: string | null };
export type Progress = { steps: Step[]; stage: string; next: { action: string; owner: string | null; href: string | null } | null;
  dependencies: string[]; complete: boolean; staffing: { have: number; need: number; unit: "confirmed" | "positions" } | null; gearList: "ready" | "open" | "none" | null; clientApproval: string };

export type ProgressInput = {
  role: Role; eventId: string; today: string; start: string; end: string;
  eventStatus: string;                                // events.status as stored (quoted, approved, staffing); shown, never changed
  productionName: string; plannerName: string;
  laborNames: Record<string, string>;                 // labor company id -> name, for companies the viewer can see
  quotes: { status: string }[];                       // what this viewer can see (planners never see drafts)
  changes: { status: string }[] | null;               // null when the viewer can't see change requests (labor)
  reqs: { id: string; status: string; headcount: number; labor_org: string | null }[];
  offers: { request_id: string; status: string; change_pending?: boolean }[]; // planners can't read offers: pass []
  hours: { status: string }[] | null;                 // null when the viewer can't see crew hours (planner)
  gear: { sections: number; empty: number; flags: number; units: number; short: number } | null; // null without gear access
  invoices: { status: string; kind: string }[] | null; // null when the viewer can't see invoices (labor)
  // Planner readiness (counts only, no items, costs or shortages), from the proposed event_readiness() function.
  // Omitted or null when switched off or not yet available: the planner then sees "Managed by the production company".
  readiness?: { gear: "none" | "preparing" | "ready" | "loaded"; sections: number; readySections: number } | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

export function showProgress(i: ProgressInput): Progress {
  const base = `/events/${i.eventId}`;
  const prod = i.role === "production", plan = i.role === "planner";
  const steps: Step[] = [];
  const ended = i.end < i.today; const over = () => ended;

  // 1. Quote and client approval (quotes + change requests).
  // Labor companies can't read quotes; for them the show's own status says whether the quote was approved.
  const approved = i.role === "labor" ? i.eventStatus !== "quoted" : i.quotes.some((q) => q.status === "approved");
  const waiting = i.quotes.some((q) => q.status === "sent");
  const changesAsked = i.quotes.some((q) => q.status === "changes");
  const drafts = i.quotes.some((q) => q.status === "draft");
  const openChanges = (i.changes ?? []).filter((c) => ["requested", "proposed", "revisions"].includes(c.status));
  const toPrice = openChanges.filter((c) => c.status !== "proposed").length, toApprove = openChanges.filter((c) => c.status === "proposed").length;
  let q: Step;
  if (approved) q = { key: "quote", label: "Quote", state: openChanges.length ? "current" : "done", owner: toApprove ? i.plannerName : toPrice ? i.productionName : null,
    detail: openChanges.length ? `Quote approved · ${plural(openChanges.length, "change request")} open` : "Quote approved",
    next: toApprove ? "Approve or decline the priced change" : toPrice ? "Price the change request" : null, href: `${base}/money` };
  else if (changesAsked) q = { key: "quote", label: "Quote", state: "current", owner: i.productionName, detail: "The planner asked for changes", next: "Revise and resend the quote", href: `${base}/money` };
  else if (waiting) q = { key: "quote", label: "Quote", state: "current", owner: i.plannerName, detail: "Quote sent, waiting for approval", next: "Approve the quote or ask for changes", href: `${base}/money` };
  else q = { key: "quote", label: "Quote", state: "current", owner: i.productionName, detail: prod && drafts ? "Quote drafted, not sent yet" : "No quote yet",
    next: prod && drafts ? "Send the quote to the planner" : "Build and send the quote", href: `${base}/money` };
  if (i.role === "labor") q = { ...q, owner: q.owner, detail: approved ? "Quote approved" : "Quote in progress between planner and production", next: null, href: null };
  steps.push(q);

  // 2. Staffing. Production and labor count confirmed bookings per position (a crew member who can't make a changed
  // call is 'unavailable' and the position reopens). Planners can't read bookings, so they see positions fully staffed.
  const need = i.reqs.reduce((n, r) => n + r.headcount, 0);
  const conf = new Map<string, number>(); i.offers.forEach((o) => { if (o.status === "confirmed") conf.set(o.request_id, (conf.get(o.request_id) ?? 0) + 1); });
  const have = plan ? i.reqs.reduce((n, r) => n + (r.status === "filled" ? r.headcount : 0), 0)
    : i.reqs.reduce((n, r) => n + Math.min(conf.get(r.id) ?? 0, r.headcount), 0);
  const notRouted = i.reqs.filter((r) => r.status === "draft").length;
  const openOrgs = [...new Set(i.reqs.filter((r) => r.status !== "draft" && r.labor_org && (plan ? r.status !== "filled" : (conf.get(r.id) ?? 0) < r.headcount)).map((r) => r.labor_org as string))];
  const openOwner = openOrgs.map((o) => i.laborNames[o]).filter(Boolean).join(", ") || "The labor team";
  const pendingCalls = i.offers.filter((o) => o.status === "confirmed" && o.change_pending).length;
  const unit = plan ? "crew in fully staffed positions" : "confirmed";
  let st: Step;
  if (need === 0) st = { key: "staffing", label: "Crew", state: over() ? "na" : "todo", owner: i.productionName, detail: over() ? "No crew booked" : "No crew requested", next: over() ? null : "Add crew positions if this show needs crew", href: base };
  else if (have >= need) st = { key: "staffing", label: "Crew", state: pendingCalls ? "current" : "done", owner: pendingCalls ? "Crew" : null,
    detail: `All ${need} crew ${plan ? "positions filled" : "confirmed"}${pendingCalls ? ` · ${plural(pendingCalls, "call change")} waiting on crew` : ""}`, next: pendingCalls ? "Crew to accept the changed call" : null, href: base };
  else if (notRouted) st = { key: "staffing", label: "Crew", state: "current", owner: i.productionName, detail: `${have} of ${need} ${unit} · ${plural(notRouted, "position")} not sent to labor`, next: "Send open positions to a labor team", href: base };
  else st = { key: "staffing", label: "Crew", state: "current", owner: openOwner, detail: `${have} of ${need} ${unit}`, next: "Confirm the remaining crew", href: base };
  steps.push(st);

  // 3. Equipment (only with gear access; otherwise production handles it).
  let g: Step;
  const rd = i.role === "planner" ? i.readiness ?? null : null;
  if (!i.gear && rd) {
    // Planner view: readiness only. The planner can't act on gear, so there is no next action or link, and no shortage detail.
    if (rd.gear === "none") g = { key: "gear", label: "Gear", state: ended ? "na" : "todo", owner: i.productionName, detail: "No gear list yet", next: null, href: null };
    else if (rd.gear === "preparing") g = { key: "gear", label: "Gear", state: "current", owner: i.productionName, detail: `Gear being prepared · ${rd.readySections} of ${plural(rd.sections, "section")} ready`, next: null, href: null };
    else g = { key: "gear", label: "Gear", state: "done", owner: null, detail: rd.gear === "loaded" ? "Gear loaded" : "Gear ready", next: null, href: null };
  }
  else if (!i.gear) g = { key: "gear", label: "Gear", state: "na", owner: i.productionName, detail: "Managed by the production company", next: null, href: null };
  else if (i.gear.sections === 0) g = { key: "gear", label: "Gear", state: ended ? "na" : "todo", owner: "Warehouse", detail: "No gear list", next: ended ? null : "Start the gear list if this show needs gear", href: `${base}/gear` };
  else if (i.gear.short > 0) g = { key: "gear", label: "Gear", state: "current", owner: "Warehouse", detail: `${plural(i.gear.short, "item")} short`, next: "Rent or reassign the short items", href: `${base}/gear` };
  else if (i.gear.flags > 0 || i.gear.empty > 0) g = { key: "gear", label: "Gear", state: "current", owner: "Warehouse", detail: [i.gear.flags ? `${plural(i.gear.flags, "section")} to review` : "", i.gear.empty ? `${plural(i.gear.empty, "empty section")}` : ""].filter(Boolean).join(" · "), next: "Finish the gear list", href: `${base}/gear` };
  else g = { key: "gear", label: "Gear", state: "done", owner: null, detail: `Gear list ready · ${plural(i.gear.units, "unit")}`, next: null, href: `${base}/gear` };
  steps.push(g);

  // 4. Show day.
  const until = daysBetween(i.today, i.start), live = i.start <= i.today && !ended;
  steps.push({ key: "showday", label: "Show day", state: ended ? "done" : live ? "current" : "todo", owner: null,
    detail: ended ? "Show ended" : live ? "On site now" : until === 1 ? "Starts tomorrow" : `Starts in ${until} days`, next: null, href: plan ? null : `${base}/day` });

  // 5. Hours (after the show; only the crew's companies and production can see them).
  const confirmed = i.offers.filter((o) => o.status === "confirmed").length;
  let h: Step;
  const crewCos = Object.values(i.laborNames).join(", ") || i.productionName;
  if (!i.hours) h = { key: "hours", label: "Hours", state: ended ? "na" : "todo", owner: crewCos, detail: "Tracked by the crew's companies", next: null, href: null };
  else if (!ended) h = { key: "hours", label: "Hours", state: "todo", owner: null, detail: "Crew enter hours after the show", next: null, href: base };
  else {
    const toReview = i.hours.filter((x) => x.status === "submitted").length, fix = i.hours.filter((x) => x.status === "correction").length;
    const ok = i.hours.filter((x) => x.status === "approved").length, missing = Math.max(confirmed - i.hours.length, 0);
    if (confirmed === 0) h = { key: "hours", label: "Hours", state: "done", owner: null, detail: "No booked crew", next: null, href: base };
    else if (toReview) h = { key: "hours", label: "Hours", state: "current", owner: crewCos, detail: `${plural(toReview, "timesheet")} to review`, next: "Review submitted hours", href: base };
    else if (missing || fix) h = { key: "hours", label: "Hours", state: "current", owner: "Crew", detail: [missing ? `${plural(missing, "crew member")} haven't entered hours` : "", fix ? `${plural(fix, "correction")} requested` : ""].filter(Boolean).join(" · "), next: "Crew to submit or correct hours", href: base };
    else h = { key: "hours", label: "Hours", state: "done", owner: null, detail: `All ${ok} timesheets approved`, next: null, href: base };
  }
  steps.push(h);

  // 6. Billing (invoices; billing is off during the pilot: invoices are recorded, nothing is charged).
  let b: Step;
  if (!i.invoices) b = { key: "billing", label: "Billing", state: "na", owner: i.productionName, detail: "Handled between production and the planner", next: null, href: null };
  else {
    const live_ = i.invoices.filter((x) => x.status !== "void");
    const rank: Record<string, number> = { paid: 3, sent: 2, draft: 1 };
    const final = live_.filter((x) => x.kind === "final").sort((a, b) => (rank[b.status] ?? 0) - (rank[a.status] ?? 0))[0];
    if (final?.status === "paid") b = { key: "billing", label: "Billing", state: "done", owner: null, detail: "Final invoice paid", next: null, href: `${base}/money` };
    else if (final?.status === "sent") b = { key: "billing", label: "Billing", state: "current", owner: i.plannerName, detail: "Final invoice sent", next: "Pay the final invoice", href: `${base}/money` };
    else if (ended) b = { key: "billing", label: "Billing", state: "current", owner: i.productionName, detail: final ? "Final invoice drafted, not sent" : "No final invoice yet", next: "Send the final invoice", href: `${base}/money` };
    else b = { key: "billing", label: "Billing", state: "todo", owner: null, detail: live_.some((x) => x.status !== "draft") ? `${plural(live_.filter((x) => x.status !== "draft").length, "invoice")} sent so far` : "Final invoice after the show", next: null, href: `${base}/money` };
  }
  steps.push(b);

  // Overall: the first step that isn't done (show day only counts once it's here), plus what is holding things up.
  const active = steps.filter((x) => x.state !== "na");
  // Not-started steps only count as the stage before the show (quote, crew, gear); hours and billing come after it.
  // Optional steps with nothing in them (no crew requested, no gear list) never become the stage on their own.
  const optionalEmpty = (x: Step) => (x.key === "staffing" && need === 0) || (x.key === "gear" && i.gear?.sections === 0);
  const cur = active.find((x) => x.state === "current") ?? active.find((x) => x.state === "todo" && ["quote", "staffing", "gear"].includes(x.key) && !optionalEmpty(x));
  const complete = ended && active.every((x) => x.state === "done");
  const deps: string[] = [];
  if (!approved && need > 0) deps.push("Crew bookings wait on quote approval");
  if (st.state === "current" && need > have && live) deps.push("Show is running with open crew positions");
  if (g.state === "current" && i.gear?.short) deps.push("Gear shortages must be rented or reassigned before load-in");
  if (pendingCalls) deps.push(`${plural(pendingCalls, "crew call change")} not yet accepted`);
  if (b.state === "current" && h.state === "current") deps.push("Final billing usually waits for approved hours");
  const clientApproval = approved ? (toApprove ? `Quote approved · ${plural(toApprove, "change")} awaiting approval` : "Quote approved") : waiting ? "Waiting for approval" : changesAsked ? "Changes requested" : "Not sent yet";
  return { steps, stage: complete ? "Complete" : cur ? cur.label : ended ? "Wrap-up" : "Ready", next: cur?.next ? { action: cur.next, owner: cur.owner, href: cur.href } : null,
    dependencies: deps, complete, staffing: need ? { have, need, unit: plan ? "positions" : "confirmed" } : null,
    gearList: !i.gear ? null : i.gear.sections === 0 ? "none" : g.state === "done" ? "ready" : "open", clientApproval };
}
