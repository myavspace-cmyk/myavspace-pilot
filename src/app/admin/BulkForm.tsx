"use client";
import { useEffect, useState } from "react";
import LucideIcon from "../LucideIcon";
import { ACCOUNT_ACTIONS, FIELDS, MEMBERSHIP_ACTIONS, type BatchKind } from "@/lib/batch";
import { createBatch } from "./batches/actions";

type PlanOpt = { code: string; name: string; acct: string; annual: boolean };

// The bulk-change panel. Row checkboxes elsewhere on the page join this form with form="bulk".
// Submitting prepares a preview only; the change runs after the confirmation step.
export default function BulkForm({ kind, filteredIds, filterLabel, total, plans = [], back }: {
  kind: BatchKind; filteredIds: string[]; filterLabel: string; total: number; plans?: PlanOpt[]; back: string;
}) {
  const actions = kind === "membership" ? MEMBERSHIP_ACTIONS : ACCOUNT_ACTIONS;
  const [action, setAction] = useState(Object.keys(actions)[0]);
  const [mode, setMode] = useState("selected");
  const [picked, setPicked] = useState(0);
  useEffect(() => {
    const count = () => setPicked(document.querySelectorAll('input[name="t"][form="bulk"]:checked').length);
    document.addEventListener("change", count); count();
    return () => document.removeEventListener("change", count);
  }, []);
  const toggleAll = (on: boolean) => {
    document.querySelectorAll<HTMLInputElement>('input[name="t"][form="bulk"]').forEach((c) => { c.checked = on; });
    setPicked(on ? filteredIds.length : 0);
  };
  const show = (k: string) => (FIELDS[action] ?? []).includes(k);
  const count = mode === "all" ? total : mode === "filtered" ? filteredIds.length : picked;
  return (
    <form id="bulk" action={createBatch} className="bulk" data-testid="bulk-form">
      <input type="hidden" name="kind" value={kind} /><input type="hidden" name="back" value={back} />
      <input type="hidden" name="filtered_ids" value={filteredIds.join(",")} /><input type="hidden" name="filter_label" value={filterLabel} />
      <div className="bulk-head">
        <b><LucideIcon name="list-checks" size={16} /> Bulk change</b>
        <label className="small row" style={{ gap: 6 }}><input type="checkbox" onChange={(e) => toggleAll(e.target.checked)} data-testid="select-all" style={{ width: "auto" }} /> Select all {filteredIds.length} shown</label>
      </div>
      <fieldset className="bulk-mode small">
        <label><input type="radio" name="mode" value="selected" checked={mode === "selected"} onChange={() => setMode("selected")} /> Selected rows ({picked})</label>
        <label><input type="radio" name="mode" value="filtered" checked={mode === "filtered"} onChange={() => setMode("filtered")} /> Everything matching the filters ({filteredIds.length})</label>
        <label><input type="radio" name="mode" value="all" checked={mode === "all"} onChange={() => setMode("all")} /> All eligible accounts ({total})</label>
      </fieldset>
      <div className="form bulk-fields">
        <label className="f">Change<select name="action" value={action} onChange={(e) => setAction(e.target.value)} data-testid="bulk-action">
          {Object.entries(actions).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {show("plan") && <label className="f">Plan<select name="plan" required>{plans.map((p) => <option key={p.code} value={p.code}>{p.name} ({p.acct === "free" ? "freelancer" : p.acct})</option>)}</select></label>}
        {show("interval") && <label className="f">Billing<select name="interval" defaultValue=""><option value="">Keep current</option><option value="month">Monthly</option><option value="year">Annual</option></select></label>}
        {show("until") && <label className="f">Until<input type="date" name="until" required /></label>}
        {show("until_opt") && <label className="f">Until (optional)<input type="date" name="until_opt" /></label>}
        {show("until_dt") && <label className="f">Suspend until<input type="date" name="until_dt" required /></label>}
        {show("code") && <label className="f">Promo code<input name="code" required maxLength={32} style={{ textTransform: "uppercase" }} /></label>}
        {show("days") && <label className="f">Extra days<input type="number" name="days" min={1} max={365} required /></label>}
        {show("pct") && <label className="f">Percent off<input type="number" name="pct" min={0} max={100} step="0.01" /></label>}
        {show("amount") && <label className="f">Amount off ($ per billing period)<input type="number" name="amount" min={0} step="0.01" /></label>}
        {show("auto_renew") && <label className="f">Auto-renew<select name="auto_renew" defaultValue=""><option value="">Keep</option><option value="on">On</option><option value="off">Off</option></select></label>}
        {show("renews_on") && <label className="f">Renews on<input type="date" name="renews_on" /></label>}
        {show("expires_on") && <label className="f">Expires on<input type="date" name="expires_on" /></label>}
        {(show("note") || show("note_req")) && <label className="f full">{show("note_req") ? "Note" : "Note to the account (optional)"}<input name="note" maxLength={400} required={show("note_req")} /></label>}
        {show("consent") && <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="consent" value="1" style={{ width: "auto" }} /> Customer agreed to any price increase (otherwise schedule it 30+ days ahead)</label>}
        {show("start_trial") && <label className="f full row small" style={{ gap: 6 }}><input type="checkbox" name="start_trial" value="1" style={{ width: "auto" }} /> Start the plan&apos;s free trial</label>}
        <label className="f">Effective date (blank = now)<input type="date" name="effective_on" /></label>
        <label className="f full">Reason (recorded in the audit log)<input name="reason" required minLength={3} maxLength={400} data-testid="bulk-reason" /></label>
        <div className="row full" style={{ gap: 10 }}>
          <button className="qz-btn pri" disabled={count === 0} data-testid="bulk-preview"><LucideIcon name="clipboard-check" /><span>Preview {count} account{count === 1 ? "" : "s"}</span></button>
          <span className="small mut">Next you&apos;ll see every account before and after. Nothing changes until you confirm.{count > 25 || mode === "all" ? " Over 25 accounts needs a second admin." : ""}</span>
        </div>
      </div>
    </form>
  );
}
