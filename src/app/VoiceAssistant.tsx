"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import "./voice-assistant.css";

type Phase = "idle" | "connecting" | "listening" | "thinking" | "speaking";
type Connection = { abort: AbortController; pc?: RTCPeerConnection; stream?: MediaStream; dc?: RTCDataChannel; timer?: ReturnType<typeof setTimeout> };

export function AssistantCharacter({ phase }: { phase: Phase }) {
  return <svg className={"va-character va-" + phase} viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="57" fill="#251035" stroke="#a855f7" strokeWidth="3" />
    <path d="M24 104 Q28 83 46 81 L74 81 Q92 83 96 104" fill="#17141e" stroke="#b87df0" strokeWidth="2" />
    <path d="M45 82 L60 96 L75 82" fill="none" stroke="#a855f7" strokeWidth="4" />
    <path d="M30 53 Q28 22 60 20 Q92 22 90 53" fill="none" stroke="#c4a2e6" strokeWidth="6" />
    <rect x="33" y="31" width="54" height="51" rx="23" fill="#e4d7ef" />
    <path d="M34 49 Q33 27 59 27 Q84 28 86 45 Q67 43 56 36 Q46 49 34 49" fill="#433052" />
    <g fill="#382644" className="va-eyes"><ellipse cx="48" cy="54" rx="3" ry="4" /><ellipse cx="72" cy="54" rx="3" ry="4" /></g>
    <path className="va-mouth" d="M51 66 Q60 73 69 66" fill="none" stroke="#624478" strokeWidth="3" strokeLinecap="round" />
    <rect x="25" y="47" width="9" height="20" rx="4" fill="#a855f7" />
    <rect x="86" y="47" width="9" height="20" rx="4" fill="#a855f7" />
    <path d="M92 63 Q88 75 72 75" fill="none" stroke="#60407a" strokeWidth="3" />
    <circle cx="71" cy="75" r="3" fill="#a855f7" />
  </svg>;
}

function dispose(c: Connection) {
  c.abort.abort();
  if (c.timer) clearTimeout(c.timer);
  c.dc?.close();
  c.pc?.close();
  c.stream?.getTracks().forEach(t => t.stop());
}

export default function VoiceAssistant() {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [caption, setCaption] = useState("");
  const [draft, setDraft] = useState("");
  const [needsAudio, setNeedsAudio] = useState(false);
  const [muted, setMuted] = useState(false);
  const connection = useRef<Connection | null>(null);
  const audio = useRef<HTMLAudioElement>(null);

  useEffect(() => () => {
    if (connection.current) dispose(connection.current);
    connection.current = null;
  }, []);

  function stop() {
    const c = connection.current;
    connection.current = null;
    if (c) dispose(c);
    if (audio.current) audio.current.srcObject = null;
    setPhase("idle"); setMuted(false); setNeedsAudio(false);
  }

  async function start() {
    if (connection.current) return;
    setError(""); setCaption(""); setPhase("connecting");
    const c: Connection = { abort: new AbortController() };
    connection.current = c;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined")
        throw new Error("unsupported");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      c.stream = stream;
      if (connection.current !== c) { dispose(c); return; }
      const pc = new RTCPeerConnection();
      c.pc = pc;
      pc.ontrack = e => {
        if (connection.current !== c || !audio.current) return;
        audio.current.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void audio.current.play().catch(() => setNeedsAudio(true));
      };
      pc.onconnectionstatechange = () => {
        if (connection.current === c && (pc.connectionState === "failed" || pc.connectionState === "closed")) {
          stop(); setError("The voice connection ended. Please try again.");
        }
      };
      stream.getTracks().forEach(t => pc.addTrack(t, stream));
      const dc = pc.createDataChannel("oai-events");
      c.dc = dc;
      dc.onopen = () => { if (connection.current === c) setPhase("listening"); };
      dc.onmessage = e => {
        if (connection.current !== c) return;
        try {
          const event = JSON.parse(String(e.data)) as { type: string; delta?: string };
          if (event.type === "input_audio_buffer.speech_started") setPhase("listening");
          if (event.type === "input_audio_buffer.speech_stopped" || event.type === "response.created") setPhase("thinking");
          if (event.type === "output_audio_buffer.started" || event.type === "response.output_audio.delta") setPhase("speaking");
          if (event.type === "output_audio_buffer.stopped") setPhase("listening");
          if (event.type === "response.output_audio_transcript.delta" && typeof event.delta === "string")
            setCaption(s => (s + event.delta).slice(-4000));
          if (event.type === "response.created") setCaption("");
          if (event.type === "error") setError("The voice service reported an error. End the session and try again.");
        } catch { /* Ignore non-JSON data channel messages. */ }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (connection.current !== c) { dispose(c); return; }
      const res = await fetch("/api/voice-assistant/session", {
        method: "POST", headers: { "Content-Type": "application/sdp" }, body: offer.sdp,
        signal: AbortSignal.any([c.abort.signal, AbortSignal.timeout(25_000)]),
      });
      if (!res.ok) throw new Error("service");
      const sdp = await res.text();
      if (connection.current !== c) { dispose(c); return; }
      await pc.setRemoteDescription({ type: "answer", sdp });
      // Client-side safety timeout. Provider-side limits are still needed for a spending cap.
      c.timer = setTimeout(() => { if (connection.current === c) { stop(); setError("Session ended after five minutes."); } }, 300_000);
    } catch (e) {
      dispose(c);
      if (connection.current !== c) return;
      connection.current = null; setPhase("idle");
      setError(e instanceof Error && e.name === "NotAllowedError" ? "Microphone permission was denied."
        : e instanceof Error && e.message === "unsupported" ? "Voice requires a supported browser over HTTPS."
        : "Could not connect to the voice service. Please try again.");
    }
  }

  function sendText(e: FormEvent) {
    e.preventDefault();
    const dc = connection.current?.dc;
    if (!draft.trim() || dc?.readyState !== "open") return;
    dc.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user",
      content: [{ type: "input_text", text: draft.trim().slice(0, 1000) }] } }));
    dc.send(JSON.stringify({ type: "response.create" }));
    setDraft(""); setPhase("thinking");
  }

  return <div className="va-root">
    <audio ref={audio} autoPlay />
    {open && <section className="va-panel" aria-label="MyAVSpace voice assistant">
      <div className="va-heading"><AssistantCharacter phase={phase} /><div><strong>MyAVSpace Assistant</strong>
        <div role="status" className="va-status">{phase === "idle" ? "Ready" : phase[0].toUpperCase() + phase.slice(1)}</div></div>
        <button type="button" className="va-close" aria-label="Close assistant" onClick={() => { stop(); setOpen(false); }}>×</button>
      </div>
      <p>Voice is sent to OpenAI while your session is active. Microphone access starts only when you choose Start voice.</p>
      {error && <p role="alert" className="va-error">{error}</p>}
      {caption && <div className="va-caption" aria-live="polite">{caption}</div>}
      {phase === "idle" ? <button type="button" onClick={() => void start()}>Start voice</button> :
        <div className="va-controls">
          <button type="button" disabled={phase === "connecting"} onClick={() => {
            const tracks = connection.current?.stream?.getAudioTracks() ?? [];
            tracks.forEach(t => { t.enabled = muted; }); setMuted(!muted);
          }}>{muted ? "Unmute" : "Mute"}</button>
          <button type="button" onClick={stop}>End session</button>
        </div>}
      {needsAudio && <button type="button" onClick={() => {
        void audio.current?.play().then(() => setNeedsAudio(false)).catch(() => setError("Audio playback is blocked by your browser."));
      }}>Enable sound</button>}
      {phase !== "idle" && phase !== "connecting" && <form className="va-text" onSubmit={sendText}>
        <input aria-label="Type to assistant" placeholder="Or type a message" maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} />
        <button type="submit" disabled={!draft.trim()}>Send</button>
      </form>}
    </section>}
    <button type="button" className="va-launch" aria-label={open ? "Close assistant" : "Open MyAVSpace assistant"}
      aria-expanded={open} onClick={() => { if (open) stop(); setOpen(!open); }}>
      <AssistantCharacter phase={phase} />
    </button>
  </div>;
}
