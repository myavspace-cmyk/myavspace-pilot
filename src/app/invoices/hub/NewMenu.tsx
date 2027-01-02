// "New": one button that asks what you're making, so nobody has to know which page to start from.
import Link from "next/link";
import "./hub.css";
export default function NewMenu({ items }: { items: { href: string; label: string; hint: string }[] }) {
  if (!items.length) return null;
  return <details className="ih-new" data-testid="hub-new"><summary className="btn pri">New</summary><div className="ih-menu">{items.map((i) => <Link key={i.href + i.label} href={i.href}>{i.label}<small>{i.hint}</small></Link>)}</div></details>;
}
