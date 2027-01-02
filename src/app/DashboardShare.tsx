"use client";
import { useRef, useState } from "react";
import { getShareDashboard, logShareAction } from "./share-actions";
import { shareMessage, SHARE_LABELS, type ShareAction, type ShareDashboard, type ShareWorkstation } from "@/lib/share-marketing";
import "./dashboard-share.css";

export default function DashboardShare({ workstation }: { workstation: ShareWorkstation }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<ShareDashboard | null>(null);
  const [link, setLink] = useState("");
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  async function open() {
    dialog.current?.showModal();
    setLoading(true); setNotice(""); setData(null);
    try {
      const result = await getShareDashboard(workstation);
      if ("error" in result) setNotice(result.error ?? "Sharing is unavailable.");
      else { setData(result.data); setLink(result.link); setBody(result.data.body); }
    } catch { setNotice("Sharing is unavailable right now. Please try again."); }
    finally { setLoading(false); }
  }
  function record(action: ShareAction) {
    if (data) void logShareAction(data.code, action).catch(() => {});
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      record("copy"); setNotice("Link copied.");
    } catch { setNotice("Copy the link from the field below."); }
  }
  async function nativeShare() {
    if (!data) return;
    try {
      await navigator.share({ text: shareMessage(body, link) });
      record("native"); setNotice("Shared with your device’s sharing menu.");
    } catch { /* Canceling the share sheet is normal. */ }
  }
  const msg = shareMessage(body, link);
  const sms = "sms:" + (typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent) ? "&" : "?") + "body=" + encodeURIComponent(msg);
  return <>
    <button type="button" className="dashboard-share-trigger" onClick={() => void open()} aria-haspopup="dialog">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
        <path d="M7 10.2 16.2 4.8l1.5 2.6-9.2 5.4zm1.5 1 9.2 5.4-1.5 2.6L7 13.8z"/>
        <circle cx="5.5" cy="12" r="3.5"/><circle cx="18" cy="5.5" r="3.5"/><circle cx="18" cy="18.5" r="3.5"/>
      </svg> <span>Share</span>
    </button>
    <dialog ref={dialog} className="dashboard-share-dialog" aria-labelledby="dashboard-share-title">
      <div className="dashboard-share-card">
        <div className="dashboard-share-heading"><h2 id="dashboard-share-title">Share MyAVSpace</h2>
          <button type="button" className="btn ghost" onClick={() => dialog.current?.close()} aria-label="Close sharing panel">Close</button></div>
        {loading && <p role="status">Loading your share link…</p>}
        {data && !data.enabled && <p>Sharing for this workstation is currently paused.</p>}
        {data?.enabled && <>
          <p className="small mut">{SHARE_LABELS[workstation]} message. Edit it before sharing.</p>
          <label className="f">Message<textarea value={body} maxLength={1200} rows={5} onChange={e => setBody(e.target.value)} /></label>
          <label className="f">Your link<input readOnly value={link} onFocus={e => e.currentTarget.select()} /></label>
          <div className="dashboard-share-actions">
            <a className="btn pri" href={sms} onClick={() => record("sms")}>Share by text</a>
            <a className="btn" href={"mailto:?subject=" + encodeURIComponent("Explore MyAVSpace") + "&body=" + encodeURIComponent(msg)} onClick={() => record("email")}>Email</a>
            <button type="button" className="btn" onClick={() => void copy()}>Copy link</button>
            {typeof navigator !== "undefined" && typeof navigator.share === "function" &&
              <button type="button" className="btn" onClick={() => void nativeShare()}>More options</button>}
          </div>
          <p className="small mut">Your stats · {data.actions} sharing actions · {data.visits} link visits · {data.signups} signups</p>
          <p className="small mut">Opening a composer does not confirm a message was sent.</p>
        </>}
        {notice && <p role="status">{notice}</p>}
      </div>
    </dialog>
  </>;
}
