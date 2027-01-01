// Status buttons for a freelancer's outside invoice, on its Download PDF page. "Paid" only records a payment made
// outside the app (pilot: no money moves through MyAVSpace).
import { setOutsideInvoice } from "./actions";

export default function OutsideStatus({ id, status }: { id: string; status: string }) {
  const f = (s: string, label: string, pri = false, note = false) => (
    <form action={setOutsideInvoice} className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={s} />
      {note && <input name="note" maxLength={200} placeholder="How it was paid (optional)" aria-label="How it was paid" style={{ flex: "1 1 200px", minWidth: 0 }} />}
      <button className={`btn sm${pri ? " pri" : ""}`} data-testid={`outside-${s}`}>{label}</button>
    </form>
  );
  return (
    <section className="box ip-email no-print" data-testid="outside-status" aria-label="Invoice status">
      <h2>Status</h2>
      {status === "sent" && <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>{f("paid", "Record payment", true, true)}{f("void", "Void")}</div>}
      {status === "paid" && f("sent", "Undo payment")}
      {status === "void" && <p className="small mut">This invoice is void.</p>}
    </section>
  );
}
