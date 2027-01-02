"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PersonAvatar from "@/app/PersonAvatar";
import { AI_NOTE, MIC, canDelete, micName, micSrc, type ChatMsg, type Group } from "@/lib/groups";
import { deleteMessage, markRead, postMessage, reactTo, reportMessage } from "../actions";
import { upload } from "../client";
import GroupIcon from "../GroupIcon";

// The chat room: full screen on phones, a tall panel on computers. The database decides who may do what; this only shows
// the options that will work.
type Props = { g: Group; list: ChatMsg[]; photoUrl?: string; backdropUrl?: string; older?: string; newest?: string; failed?: boolean; flash?: { msg?: string; err?: string }; members: string };
const P = { back: "M15 18l-6-6 6-6", send: "M4 12l16-8-6 16-3-7z", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01", dots: "M12 6h.01M12 12h.01M12 18h.01", x: "M6 6l12 12M18 6L6 18", down: "M6 9l6 6 6-6" };
const Icon = ({ d, size = 22, bold }: { d: string; size?: number; bold?: boolean }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={bold ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export default function ChatRoom({ g, list, photoUrl, backdropUrl, older, newest, failed, flash, members }: Props) {
  const router = useRouter(); const scroll = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState<ChatMsg | null>(null); const [zoom, setZoom] = useState<ChatMsg | null>(null); const [reply, setReply] = useState<ChatMsg | null>(null);
  const [note, setNote] = useState(flash?.err ?? flash?.msg ?? ""); const [below, setBelow] = useState(false);
  const last = list.at(-1)?.id ?? 0; const lastMine = !!list.at(-1)?.mine; const seen = useRef(0);
  const live = !g.closed && !g.paused; const extras = live && !!list[0]?.reactions;
  const creator = g.people.find((p) => p.role === "creator")?.id;
  const toEnd = () => { const el = scroll.current; if (el) el.scrollTop = el.scrollHeight; setBelow(false); };
  const nearEnd = () => { const el = scroll.current; return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160; };

  // New messages: stay at the bottom if you were there, otherwise offer a button instead of jumping.
  useEffect(() => {
    if (newest) return;
    if (!seen.current || lastMine || nearEnd()) toEnd(); else if (last > seen.current) setBelow(true);
    seen.current = last; if (last) markRead(g.id).catch(() => undefined);
  }, [last, lastMine, newest, g.id]);
  // Keeps the message bar above the phone's keyboard.
  useEffect(() => {
    const v = window.visualViewport; if (!v) return;
    const fit = () => { document.documentElement.style.setProperty("--chat-h", `${Math.round(v.height)}px`); document.documentElement.style.setProperty("--chat-y", `${Math.round(v.offsetTop)}px`); };
    fit(); v.addEventListener("resize", fit); v.addEventListener("scroll", fit);
    return () => { v.removeEventListener("resize", fit); v.removeEventListener("scroll", fit); document.documentElement.style.removeProperty("--chat-h"); document.documentElement.style.removeProperty("--chat-y"); };
  }, []);
  const busy = !!open || !!zoom;
  useEffect(() => { if (busy) return; const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 10000); return () => clearInterval(t); }, [router, busy]);

  const act = async (run: Promise<string | null>, done = "") => { setOpen(null); const bad = await run.catch(() => "That didn't work. Try again."); setNote(bad ?? done); router.refresh(); };
  const jump = (id: number) => { const el = document.getElementById(`m${id}`); if (!el) return; el.scrollIntoView({ block: "center" }); el.classList.add("hit"); setTimeout(() => el.classList.remove("hit"), 1200); };

  return <div className="chat" data-backdrop={g.backdrop ?? "plain"} data-testid="chat-room" style={{ "--gc": g.color } as React.CSSProperties}>
    <header className="chat-top">
      <Link href="/messages" className="chat-ib" aria-label="Back to Messages"><Icon d={P.back} size={26} /></Link>
      <Link href={`/messages/groups/${g.id}/settings`} className="chat-who" data-testid="group-settings"><GroupIcon title={g.title} color="rgba(0,0,0,.28)" url={photoUrl} size={40} />
        <span><h1>{g.title}</h1><small>{members}</small></span></Link>
      <Link href={`/messages/groups/${g.id}/settings`} className="chat-ib" aria-label={g.role === "member" ? "Group details" : "Manage group"}><Icon d={P.dots} bold /></Link>
    </header>
    {(g.to_review ?? 0) > 0 && <Link className="chat-bar" href={`/messages/groups/${g.id}/review`} data-testid="to-review">{g.to_review} {g.to_review === 1 ? "message needs" : "messages need"} your review</Link>}
    {g.paused && <p className="chat-bar">MyAVSpace paused this group{g.pause_reason && g.role !== "member" ? `: ${g.pause_reason}` : ""}. You can read it, but nobody can post.</p>}
    {g.closed && <p className="chat-bar">This group is closed. You can still read it.</p>}
    {note && <p className={`chat-bar${flash?.err === note ? " bad" : ""}`} role="status">{note} <button type="button" onClick={() => setNote("")} aria-label="Dismiss"><Icon d={P.x} size={16} /></button></p>}

    <div className="chat-scroll" ref={scroll} onScroll={() => { if (below && nearEnd()) setBelow(false); }} style={backdropUrl ? { backgroundImage: `url("${backdropUrl}")` } : undefined} tabIndex={0} role="log" aria-label={`Messages in ${g.title}`}>
      {older && <p className="chat-day"><Link href={older}>Older messages</Link></p>}
      {failed ? <p className="chat-day" data-testid="load-error">Messages couldn&apos;t load. Refresh to try again.</p> : !list.length && <p className="chat-day">No messages yet. Say hello.</p>}
      {list.map((m) => <div key={m.id}>
        {m.day && <p className="chat-day"><span>{m.day}</span></p>}
        <div id={`m${m.id}`} className={`cm${m.mine ? " mine" : ""}${m.first ? " first" : ""}`} data-testid="group-msg">
          {!m.mine && <span className="cm-av">{m.first && <PersonAvatar name={m.name} photo={{ avatar_path: m.avatar_path ?? null, avatar_pos: m.avatar_pos ?? null }} />}</span>}
          <div className="cm-col">
            {m.deleted ? <p className="cm-bub gone">Message deleted</p> : <div className="cm-line">
              <div className={`cm-bub${m.photo ? " pic" : ""}`}>
                {!m.mine && m.first && <b className="cm-name">{m.name}</b>}
                {m.reply && <button type="button" className="cm-quote" onClick={() => m.reply && jump(m.reply.id)}><b>{m.reply.gone ? "Earlier message" : m.reply.name}</b><span>{m.reply.gone ? "Not available" : m.reply.body || (m.reply.photo ? "Photo" : "")}</span></button>}
                {m.photo && (m.url ? <button type="button" className="cm-pic" onClick={() => setZoom(m)} aria-label={`Open photo from ${m.mine ? "you" : m.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
                  <img src={m.url} alt={`Photo from ${m.mine ? "you" : m.name}`} onLoad={() => { if (!newest && nearEnd()) toEnd(); }} /></button> : <span>Photo unavailable</span>)}
                {m.body && <span className="cm-text">{m.body}</span>}<time className="cm-time">{m.time}</time>
              </div>
              <button type="button" className="cm-more" aria-label={`Options for message from ${m.mine ? "you" : m.name}`} aria-haspopup="dialog" onClick={() => setOpen(m)}><Icon d={P.down} size={18} /></button></div>}
            {!!m.reactions?.length && !m.deleted && <div className="cm-re">{m.reactions.map((r) => <button type="button" key={r.emoji} className={r.mine ? "on" : undefined} aria-pressed={r.mine} aria-label={`${micName(r.emoji)}: ${r.n}`} disabled={!live} onClick={() => act(reactTo(g.id, m.id, r.emoji))}><Mic k={r.emoji} size={30} /> {r.n}</button>)}</div>}
            {m.state && m.state !== "posted" && !m.deleted && <p className="cm-state" data-testid="msg-state">{m.state === "checking" || m.state === "held" ? "Waiting for review. Only you and group admins can see this." : "Not posted. Only you can see this."}</p>}
            {m.care && !m.deleted && <p className="cm-state">If you&apos;re having a hard time or thinking about hurting yourself, you can call or text 988 any time in the U.S. In an emergency, call 911.</p>}
          </div></div></div>)}
      {newest && <p className="chat-day"><Link href={newest}>Newest messages</Link></p>}
    </div>
    {below && <button type="button" className="chat-new" onClick={toEnd}>New messages <Icon d={P.down} size={16} /></button>}
    {!newest && (g.may_post ? <Bar g={g} box={box} reply={reply} clear={() => setReply(null)} sent={() => { setReply(null); router.refresh(); }} /> : live && <p className="chat-foot">Only some members can text in this group.</p>)}

    {open && <Sheet label="Message options" close={() => setOpen(null)}><Options m={open} g={g} extras={extras} canDel={canDelete(g, open, creator)} act={act} onReply={() => { setReply(open); setOpen(null); }} copied={() => { setOpen(null); setNote("Copied"); }} /></Sheet>}
    {zoom?.url && <Sheet label="Photo" close={() => setZoom(null)} full><button type="button" className="chat-x" onClick={() => setZoom(null)} aria-label="Close photo"><Icon d={P.x} /></button>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
      <img src={zoom.url} alt={`Photo from ${zoom.mine ? "you" : zoom.name}`} /></Sheet>}
  </div>;
}

// eslint-disable-next-line @next/next/no-img-element -- small static pictures, already sized
const Mic = ({ k, size }: { k: string; size: number }) => <img src={micSrc(k)} alt="" width={size} height={size} loading="lazy" decoding="async" />;

// A native dialog: it keeps keyboard focus inside and closes with Escape, the back of the sheet, or its buttons.
function Sheet({ label, close, full, children }: { label: string; close: () => void; full?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return <dialog ref={ref} className={full ? "chat-zoom" : "chat-sheet"} aria-label={label} onClose={close} onClick={(e) => { if (e.target === ref.current) close(); }}>{children}</dialog>;
}

function Options({ m, g, extras, canDel, act, onReply, copied }: { m: ChatMsg; g: Group; extras: boolean; canDel: boolean; act: (p: Promise<string | null>, done?: string) => void; onReply: () => void; copied: () => void }) {
  const [step, setStep] = useState<"" | "report" | "delete">(""); const [why, setWhy] = useState(""); const [all, setAll] = useState(false); const posted = !m.state || m.state === "posted";
  const copy = async () => { try { await navigator.clipboard.writeText(m.body); copied(); } catch { act(Promise.resolve("Couldn't copy. Press and hold the text instead.")); } };
  if (step === "report") return <form onSubmit={(e) => { e.preventDefault(); act(reportMessage(m.id, why), "Report sent to MyAVSpace. You can follow it in Support."); }}><label>What&apos;s wrong with it?<textarea rows={3} required minLength={3} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
    <button className="sh-do">Send report to MyAVSpace</button><button type="button" onClick={() => setStep("")}>Back</button></form>;
  if (step === "delete") return <><p>Delete this message for everyone?</p><button type="button" className="sh-bad" onClick={() => act(deleteMessage(g.id, m.id))}>Delete</button><button type="button" onClick={() => setStep("")}>Keep it</button></>;
  return <>{extras && posted && <div className="sh-emoji" role="group" aria-label="React">{(all ? MIC : MIC.slice(0, 6)).map(([e, label]) => { const on = !!m.reactions?.find((r) => r.emoji === e && r.mine); return <button type="button" key={e} className={on ? "on" : undefined} aria-pressed={on} aria-label={`React with Mic: ${label}`} title={label} onClick={() => act(reactTo(g.id, m.id, e))}><Mic k={e} size={52} /></button>; })}</div>}
    {extras && posted && !all && <button type="button" onClick={() => setAll(true)}>More Mic reactions</button>}
    {extras && posted && g.may_post && <button type="button" onClick={onReply}>Reply</button>}
    {m.body && <button type="button" onClick={copy}>Copy text</button>}
    {!m.mine && <button type="button" onClick={() => setStep("report")}>Report</button>}
    {canDel && <button type="button" className="sh-bad" onClick={() => setStep("delete")}>Delete</button>}</>;
}

function Bar({ g, box, reply, clear, sent }: { g: Group; box: React.RefObject<HTMLTextAreaElement | null>; reply: ChatMsg | null; clear: () => void; sent: () => void }) {
  const [body, setBody] = useState(""); const [file, setFile] = useState<File | null>(null); const [thumb, setThumb] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { if (!file) { setThumb(""); return; } const u = URL.createObjectURL(file); setThumb(u); return () => URL.revokeObjectURL(u); }, [file]);
  useEffect(() => { const t = box.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight + 2, 140)}px`; } }, [body, box]);
  useEffect(() => { if (reply) box.current?.focus(); }, [reply, box]);
  const ready = !busy && (!!body.trim() || !!file);
  const send = async () => {
    if (!ready) return; setBusy(true); setErr("");
    try { const bad = await postMessage(g.id, body, file ? await upload(file, g.id) : null, reply?.id ?? null); if (bad) setErr(bad); else { setBody(""); setFile(null); sent(); } }
    catch (x) { setErr((x as Error).message || "That didn't send. Try again."); }
    setBusy(false);
  };
  return <form className="chat-foot" data-testid="group-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
    {err && <p className="chat-err" role="alert">{err}</p>}
    {reply && <div className="chat-reply"><span><b>Replying to {reply.mine ? "yourself" : reply.name}</b>{reply.body || "Photo"}</span><button type="button" className="chat-ib" onClick={clear} aria-label="Cancel reply"><Icon d={P.x} size={18} /></button></div>}
    {file && <div className="chat-reply">{thumb && (
      // eslint-disable-next-line @next/next/no-img-element -- local preview
      <img src={thumb} alt="" />)}<span><b>Photo ready to send</b>{file.name}</span><button type="button" className="chat-ib" onClick={() => setFile(null)} aria-label="Remove photo"><Icon d={P.x} size={18} /></button></div>}
    <div className="chat-row">
      {g.may_photo && <label className="chat-ib" title="Add photo"><Icon d={P.image} /><input type="file" accept="image/*" aria-label="Add photo" className="sr" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} /></label>}
      <textarea ref={box} rows={1} aria-label="Message" placeholder="Message" maxLength={g.max_message} value={body} onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer:fine)").matches) { e.preventDefault(); send(); } }} />
      <button className="chat-send" disabled={!ready} aria-label={busy ? "Sending" : "Send"}>{busy ? <span className="chat-spin" /> : <Icon d={P.send} />}</button></div>
    {g.ai_available && g.ai_mod && <p className="chat-ai" data-testid="ai-note">{AI_NOTE}</p>}
  </form>;
}
