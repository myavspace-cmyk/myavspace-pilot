"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { markReferralChatRead, sendReferralMessage } from "./actions";

export default function ReferralComposer({ other, live, lastId }: { other: string; live: boolean; lastId: number | null }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (live) void markReferralChatRead(other).catch(() => {});
  }, [live, other, lastId]);
  useEffect(() => {
    if (!live) return;
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [live, router]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!body.trim() || pending) return;
    setPending(true); setError("");
    try {
      const result = await sendReferralMessage(other, body);
      if (result.ok) { setBody(""); router.refresh(); }
      else setError(result.error ?? "Message could not be sent.");
    } catch { setError("Message could not be sent. Try again."); }
    finally { setPending(false); }
  }
  return <form onSubmit={submit}>
    <label className="f">Message<textarea value={body} onChange={e => setBody(e.target.value)} maxLength={2000} rows={3} required /></label>
    <button className="btn pri" disabled={pending || !body.trim()} type="submit">{pending ? "Sending…" : "Send message"}</button>
    {error && <p role="alert" className="flash err">{error}</p>}
  </form>;
}
