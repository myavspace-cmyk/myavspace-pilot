"use client";
import { useEffect, useState } from "react";

// Banners and announcements from MAVS Admin > Content Management. Members can hide each one; it stays hidden on this device.
type Item = { id: string; kind: string; title: string; body: string | null; link_url: string | null; link_label: string | null };
const KEY = "mavs-hidden-notices";
export default function SiteBanner({ items }: { items: Item[] }) {
  const [hidden, setHidden] = useState<string[] | null>(null);
  useEffect(() => { try { setHidden(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { setHidden([]); } }, []);
  if (hidden === null) return null;
  const list = items.filter((i) => !hidden.includes(i.id)).slice(0, 3);
  if (!list.length) return null;
  const hide = (id: string) => { const next = [...hidden, id]; setHidden(next); try { localStorage.setItem(KEY, JSON.stringify(next.slice(-50))); } catch { /* storage unavailable */ } };
  return <div className="site-banners">{list.map((i) => (
    <div key={i.id} className={`site-banner ${i.kind}`} role="status" data-testid="site-banner">
      <div><b>{i.title}</b>{i.body && <span> {i.body.replace(/[*#_[\]()]/g, "").slice(0, 220)}</span>}
        {i.link_url && <> <a href={i.link_url}>{i.link_label || "Learn more"}</a></>}</div>
      <button type="button" className="x" aria-label={`Hide "${i.title}"`} onClick={() => hide(i.id)}>×</button>
    </div>))}</div>;
}
