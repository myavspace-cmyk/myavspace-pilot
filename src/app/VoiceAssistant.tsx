"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import "./voice-assistant.css";

type Phase = "idle" | "connecting" | "listening" | "thinking" | "speaking";
type Connection = { abort: AbortController; pc?: RTCPeerConnection; stream?: MediaStream; dc?: RTCDataChannel; timer?: ReturnType<typeof setTimeout> };

/** Mic is shared by the voice and metered assistants. The illustration is decorative. */
export function AssistantCharacter({ phase }: { phase: Phase }) {
  return <img className={"va-character va-" + phase} src="/assistants/mic.webp"
    alt="" aria-hidden="true" draggable={false} />;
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
      <div className="va-heading"><AssistantCharacter phase={phase} /><div><strong>Mic · MyAVSpace Assistant</strong>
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
    <button type="button" className="va-launch" aria-label={open ? "Close assistant" : "Open Mic, MyAVSpace assistant"}
      aria-expanded={open} onClick={() => { if (open) stop(); setOpen(!open); }}>
      <AssistantCharacter phase={phase} />
    </button>
  </div>;
}
