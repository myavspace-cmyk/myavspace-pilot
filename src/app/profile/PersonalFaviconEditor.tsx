"use client";
import { useState } from "react";
import { savePersonalFavicon } from "./favicon-actions";

export default function PersonalFaviconEditor() {
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(form: FormData) {
    setBusy(true);
    setResult("");
    try {
      const r = await savePersonalFavicon(form);
      setResult(r.message);
      if (r.ok) window.dispatchEvent(new Event("mavs-favicon-refresh"));
    } catch {
      setResult("Your logo could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="box sec">
      <h2>Personal browser icon</h2>
      <p className="small mut">Upload your personal logo for the browser tab when your account uses a personal icon. Company staff use their company logo and independent freelancers use MyAVSpace.</p>
      <form action={submit} className="form">
        <label className="f">Personal logo (PNG)<input type="file" name="logo" accept="image/png" /></label>
        <p className="small mut">Up to 512 KB. The image is scaled to fit 256 × 256 pixels.</p>
        <div><button className="btn pri" disabled={busy}>Save logo</button></div>
      </form>
      <form action={submit} style={{ marginTop: 8 }}>
        <input type="hidden" name="clear" value="1" />
        <button className="btn ghost" disabled={busy}>Remove personal logo</button>
      </form>
      <p role="status" className="small">{result}</p>
    </section>
  );
}
