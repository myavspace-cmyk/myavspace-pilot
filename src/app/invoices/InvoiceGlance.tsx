// "At a glance" cards for the invoice pages (our own design; see src/lib/invoice-glance.ts). Server-rendered, read-only:
// each card links to the section of the page that lists those invoices. Adds to the page; nothing is removed.
import Link from "next/link";
import { money } from "@/app/Shell";
import { countLabel, type Tally } from "@/lib/invoice-glance";
import "./invoice-glance.css";

export type GlanceCard = { key: string; label: string; tally: Tally; href: string; tone?: "danger" | "good"; what?: string };

export default function InvoiceGlance({ cards, create }: { cards: GlanceCard[]; create?: { label: string; href: string } }) {
  if (!cards.length && !create) return null;
  return (
    <section className="glance sec" aria-labelledby="glance-h" data-testid="invoice-glance">
      <div className="glance-top">
        <h2 id="glance-h">At a glance</h2>
        {create && <Link className="btn pri" href={create.href} data-testid="glance-create">+ {create.label}</Link>}
      </div>
      <div className="glance-grid">{cards.map((c) => (
        <Link key={c.key} href={c.href} className={`glance-card${c.tone && c.tally.count ? " " + c.tone : ""}`} data-testid={`glance-${c.key}`}>
          <span className="glance-label">{c.label}</span>
          <span className="glance-count">{countLabel(c.tally.count, c.what)}</span>
          <b className="glance-amt">{money(c.tally.total)}</b>
          <span className="glance-go" aria-hidden="true">›</span>
        </Link>
      ))}</div>
    </section>
  );
}
