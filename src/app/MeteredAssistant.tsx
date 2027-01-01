"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AssistantCharacter } from "./VoiceAssistant";
import { MAX_VOICE_SECONDS, parseUsage, type Usage } from "@/lib/ai-usage";
import "./voice-assistant.css";

type Recorder = { stream: MediaStream; context: AudioContext; source: MediaStreamAudioSourceNode;
  processor: ScriptProcessorNode; gain: GainNode; chunks: Float32Array[]; samples: number; timer?: ReturnType<typeof setTimeout> };

function release(r: Recorder) {
  if (r.timer) clearTimeout(r.timer);
  r.processor.onaudioprocess = null;
  r.source.disconnect(); r.processor.disconnect(); r.gain.disconnect();
  r.stream.getTracks().forEach(t => t.stop());
  void r.context.close().catch(() => {});
}

function encodeWav(chunks: Float32Array[], rate: number, samples: number): ArrayBuffer {
  const out = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(out);
  const tag = (offset: number, s: string) => [...s].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); tag(36, "data"); v.setUint32(40, samples * 2, true);
  let i = 0;
  for (const chunk of chunks) for (const sample of chunk) {
    if (i >= samples) return out;
    const n = Math.max(-1, Math.min(1, sample));
    v.setInt16(44 + i++ * 2, n < 0 ? n * 32768 : n * 32767, true);
  }
  return out;
}

export default function MeteredAssistant({ accountAware = false }: { accountAware?: boolean }) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [readable, setReadable] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const recorder = useRef<Recorder | null>(null);
  const request = useRef<AbortController | null>(null);
  const playback = useRef<SpeechSynthesisUtterance | null>(null);
  const generation = useRef(0);

  function cleanup() {
    generation.current++;
    if (recorder.current) { release(recorder.current); recorder.current = null; }
    request.current?.abort(); request.current = null;
    if (playback.current) { playback.current = null; window.speechSynthesis?.cancel(); }
  }
  useEffect(() => {
    window.speechSynthesis?.getVoices();
    return () => cleanup();
  }, []);

  async function status() {
    const ctl = new AbortController(); request.current = ctl;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/ai-assistant/turn", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "status" }), signal: ctl.signal });
      const body = await res.json() as { usage?: unknown };
      const u = parseUsage(body.usage);
      if (!res.ok || !u) throw new Error();
      if (!ctl.signal.aborted) setUsage(u);
    } catch { if (!ctl.signal.aborted) setError("Could not load your AI allowance."); }
    finally { if (request.current === ctl) { request.current = null; setBusy(false); } }
  }

  async function send(body: string | ArrayBuffer) {
    if (request.current) return;
    const ctl = new AbortController(); request.current = ctl;
    setBusy(true); setPhase("thinking"); setError(""); setAnswer(""); setReadable("");
    try {
      const res = await fetch("/api/ai-assistant/turn", { method: "POST",
        headers: { "Content-Type": typeof body === "string" ? "application/json" : "audio/wav" },
        body: typeof body === "string" ? JSON.stringify({ kind: "text", text: body }) : body, signal: ctl.signal });
      const data = await res.json() as { usage?: unknown; answer?: string; input?: string; error?: string };
      if (ctl.signal.aborted) return;
      const u = parseUsage(data.usage); if (u) setUsage(u);
      if (!res.ok) { setError(data.error ?? "Assistant unavailable."); return; }
      setAnswer((data.input ? "You: " + data.input + "\n\n" : "") + (data.answer ?? ""));
      setReadable(data.answer ?? "");
      setPhase("idle");
    } catch { if (!ctl.signal.aborted) setError("Assistant unavailable. Please try again."); }
    finally {
      if (request.current === ctl) { request.current = null; setBusy(false); setPhase(p => p === "thinking" ? "idle" : p); }
    }
  }

  function readAloud() {
    if (!readable || !("speechSynthesis" in window)) { setError("Device speech is unavailable."); return; }
    const voices = window.speechSynthesis.getVoices().filter(v => v.localService);
    const voice = voices.find(v => v.lang.toLowerCase().startsWith("en")) ?? voices[0];
    if (!voice) { setError("No local device voice is available. The response is shown above."); return; }
    const utterance = new SpeechSynthesisUtterance(readable);
    utterance.voice = voice; playback.current = utterance;
    utterance.onend = () => { if (playback.current === utterance) { playback.current = null; setPhase("idle"); } };
    utterance.onerror = () => { if (playback.current === utterance) { playback.current = null; setPhase("idle"); setError("Device speech failed."); } };
    setError(""); setPhase("speaking"); window.speechSynthesis.speak(utterance);
  }

  function finishRecording() {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    const rate = r.context.sampleRate;
    const wav = r.samples > 0 ? encodeWav(r.chunks, rate, r.samples) : null;
    release(r); setPhase("idle");
    if (wav) void send(wav);
  }

  async function startRecording() {
    if (busy || recorder.current || request.current) return;
    const ticket = ++generation.current;
    setError(""); setPhase("listening");
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (generation.current !== ticket) { stream.getTracks().forEach(t => t.stop()); return; }
      context = new AudioContext({ sampleRate: 24000 });
      if (context.sampleRate < 8000 || context.sampleRate > 48000) throw new Error();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const gain = context.createGain(); gain.gain.value = 0;
      const r: Recorder = { stream, context, source, processor, gain, chunks: [], samples: 0 };
      recorder.current = r;
      processor.onaudioprocess = e => {
        if (recorder.current !== r) return;
        const input = e.inputBuffer.getChannelData(0);
        const remaining = Math.floor(r.context.sampleRate * MAX_VOICE_SECONDS) - r.samples;
        const part = input.slice(0, Math.max(0, remaining));
        r.chunks.push(part); r.samples += part.length;
        if (r.samples >= Math.floor(r.context.sampleRate * MAX_VOICE_SECONDS)) finishRecording();
      };
      source.connect(processor); processor.connect(gain); gain.connect(context.destination);
      await context.resume();
      if (recorder.current === r) r.timer = setTimeout(finishRecording, MAX_VOICE_SECONDS * 1000);
    } catch {
      if (recorder.current) { release(recorder.current); recorder.current = null; }
      else { stream?.getTracks().forEach(t => t.stop()); if (context) void context.close().catch(() => {}); }
      if (generation.current === ticket) { setPhase("idle"); setError("Microphone recording is unavailable. Check browser permission and HTTPS."); }
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft.trim() || busy || phase !== "idle") return;
    const text = draft.trim(); setDraft(""); void send(text);
  }
  function close() { cleanup(); setOpen(false); setPhase("idle"); setBusy(false); }
  const noMessages = !usage || usage.messages >= usage.message_limit;
  const noVoice = noMessages || !usage || usage.voice_seconds >= usage.voice_limit;
  return <div className="va-root">
    {open && <section className="va-panel" aria-label="MyAVSpace assistant">
      <div className="va-heading"><AssistantCharacter phase={phase} /><div><strong>Mic · MyAVSpace Assistant</strong>
        <div className="va-status" role="status">{phase === "idle" ? "Ready" : phase}</div></div>
        <button className="va-close" type="button" aria-label="Close assistant" onClick={close}>×</button></div>
      {usage && <p>{Math.ceil(Math.max(0, usage.voice_limit - usage.voice_seconds) / 60)} voice min · {Math.max(0, usage.message_limit - usage.messages)} messages left. Resets {usage.resets_on} UTC.</p>}
      <p>Record up to 15 seconds per turn. Voice is sent to OpenAI for processing.</p>
      {accountAware && <p>Ask about your schedule, quote requests or crew assignments. Available information depends on your access.</p>}
      {error && <p className="va-error" role="alert">{error}</p>}
      {answer && <div className="va-caption" aria-live="polite">{answer}</div>}
      {phase === "listening" ? <button type="button" onClick={finishRecording}>Send recording</button> :
        <button type="button" disabled={busy || phase !== "idle" || noVoice} onClick={() => void startRecording()}>Record voice</button>}
      {phase === "speaking" ? <button type="button" onClick={() => { playback.current = null; window.speechSynthesis.cancel(); setPhase("idle"); }}>Stop audio</button> :
        readable && <button type="button" disabled={busy || phase !== "idle"} onClick={readAloud}>Read response aloud</button>}
      {!usage && !busy && <button type="button" onClick={() => void status()}>Retry allowance</button>}
      <form className="va-text" onSubmit={submit}>
        <input aria-label="Type to assistant" placeholder="Or type a message" maxLength={1000} value={draft} onChange={e => setDraft(e.target.value)} />
        <button disabled={!draft.trim() || busy || phase !== "idle" || noMessages}>Send</button>
      </form>
    </section>}
    <button type="button" className="va-launch" aria-label={open ? "Close assistant" : "Open Mic, MyAVSpace assistant"} aria-expanded={open}
      onClick={() => { if (open) close(); else { setOpen(true); void status(); } }}><AssistantCharacter phase={phase} /></button>
  </div>;
}
