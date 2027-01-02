"use client";
import { useMemo, useState } from "react";
import { fillTemplate, renderTransactional } from "@/lib/transactional-email";

// Subject, text and button fields for one email type, with a live preview of the finished email.
// Uses the same renderer as the send-email worker, filled with sample values.
const SAMPLE: Record<string, string> = {
  title: "New booking offer: Audio A1 · Fall Client Mixer", inviter: "Jordan Lee", org: "Coastline Crew Co",
  amount: "$1,250.00", due: "Jan 15, 2027",
  items: "- [Alex Rivera is confirmed for Audio A1 · Fall Client Mixer](/events)\n- [Hours submitted: Sam Cole · Tech Summit](/events)\n- [Taylor applied for Video Engineer](/jobs)",
};

export default function TemplateFields({ typeKey, category, subject, body, button, settings, firstName, appUrl, design }: {
  typeKey: string; category: string; subject: string; body: string; button: string;
  settings: Record<string, string>; firstName: string; appUrl: string; design?: unknown;
}) {
  const [s, setS] = useState(subject);
  const [b, setB] = useState(body);
  const [btn, setBtn] = useState(button);
  const vars = useMemo(() => (typeKey === "daily_digest" ? { ...SAMPLE, title: "3 updates" } : SAMPLE), [typeKey]);
  const platform = settings.platform_name || "MyAVSpace";
  const html = useMemo(() => renderTransactional({
    type: typeKey, category, subject: fillTemplate(s, vars, firstName, platform), body: fillTemplate(b, vars, firstName, platform),
    button: btn || "Open MyAVSpace", link: "/notifications", settings, design,
    unsub_token: category === "reminder" || category === "announcement" ? "preview" : null,
    unsub_cat: category === "reminder" ? "reminders" : category === "announcement" ? "announcements" : null,
  }, appUrl).html, [typeKey, category, s, b, btn, vars, firstName, platform, settings, appUrl, design]);
  return <>
    <label className="f full">Subject<input name="subject" required maxLength={200} value={s} onChange={(e) => setS(e.target.value)} /></label>
    <label className="f full">Text<textarea name="body" rows={6} maxLength={4000} value={b} onChange={(e) => setB(e.target.value)} /></label>
    <label className="f">Button<input name="button_label" required maxLength={40} value={btn} onChange={(e) => setBtn(e.target.value)} /></label>
    <div className="full" data-testid="email-preview">
      <p className="small mut" style={{ margin: "4px 0" }}>Preview with sample values · Subject: <b>{fillTemplate(s, vars, firstName, platform)}</b></p>
      {/* sandbox with no permissions: the preview can't run scripts or navigate this page */}
      <iframe title="Email preview" sandbox="" srcDoc={html} style={{ width: "100%", height: 460, border: "1px solid var(--line, #e3dfe8)", borderRadius: 4, background: "#f4f2f7" }} />
    </div>
  </>;
}

