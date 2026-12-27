"use client";
import { useEffect, useState } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let pending: InstallPrompt | null = null;
const changed = () => window.dispatchEvent(new Event("mavs-install-available"));

export function InstallListener() {
  useEffect(() => {
    const capture = (e: Event) => { e.preventDefault(); pending = e as InstallPrompt; changed(); };
    const installed = () => { pending = null; changed(); };
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installed);
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js").catch(() => { /* Installation guidance remains available. */ });
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

export default function PwaInstall() {
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const update = () => setInstalled(window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);
    update();
    window.addEventListener("mavs-install-available", update);
    window.addEventListener("appinstalled", update);
    return () => {
      window.removeEventListener("mavs-install-available", update);
      window.removeEventListener("appinstalled", update);
    };
  }, []);
  async function install() {
    if (!pending) { setHelp(true); return; }
    const prompt = pending;
    pending = null;
    try { await prompt.prompt(); await prompt.userChoice; } catch { setHelp(true); }
    changed();
  }
  if (installed) return <p className="small mut">MyAVSpace is installed on this device.</p>;
  return <div>
    <button type="button" className="btn pri" onClick={install}>Install app</button>
    {help && <p className="small mut" role="status">On iPhone or iPad, open this page in Safari, tap Share, then Add to Home Screen. On Android, open your browser menu and choose Install app or Add to Home screen. If the option is missing, check your browser’s installation settings.</p>}
  </div>;
}
