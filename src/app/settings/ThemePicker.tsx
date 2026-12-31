"use client";
// Settings > Appearance: Light, Dark or System is saved the moment it is picked (no Save button). The theme changes
// at once and is kept on this device (the same "theme" cookie the server reads). System keeps following the device.
import { useState } from "react";
import { applyAppearance, type Appearance } from "@/lib/appearance";

const THEMES: [Appearance, string, string][] = [["light", "Light", "Bright background"], ["dark", "Dark", "Easier on the eyes at load-out"], ["system", "System", "Follow this device"]];
const SAVED: Record<Appearance, string> = { light: "Light theme saved on this device.", dark: "Dark theme saved on this device.", system: "System theme saved. It follows this device's setting." };

export default function ThemePicker({ initial }: { initial: Appearance }) {
  const [theme, setTheme] = useState<Appearance>(initial);
  const [msg, setMsg] = useState("");
  const pick = (t: Appearance) => { setTheme(applyAppearance(document, t)); setMsg(SAVED[t]); };
  return (
    <div className="box" id="prefs-appearance" role="radiogroup" aria-labelledby="appearance-h">
      <div className="bh"><h2 id="appearance-h">Appearance</h2></div>
      <div className="list">{THEMES.map(([k, l, d]) => (
        <label key={k} className="hrow" style={{ cursor: "pointer" }}>
          <span className="row"><input type="radio" name="theme" value={k} checked={theme === k} onChange={() => pick(k)} style={{ width: "auto" }} data-testid={`theme-${k}`} />
            <span><b>{l}</b><div className="small mut">{d}</div></span></span>
        </label>
      ))}</div>
      <p className="small mut" aria-live="polite" aria-atomic="true" data-testid="theme-saved" style={{ marginTop: 10, minHeight: "1.2em" }}>{msg}</p>
    </div>
  );
}
