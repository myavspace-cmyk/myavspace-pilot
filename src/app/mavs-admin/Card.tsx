import type { ReactNode } from "react";
import LucideIcon from "../LucideIcon";

// Sign-in card for the MAVS Admin area: same auth layout as the member sign-in, with an admin badge so the two can't be confused.
// The logo comes from the Super Admin uploads (faded logo slots, via /brand-logo/*), dark or white to match the card.
export default function AdminCard({ title, sub, icon = "shield-check", err, msg, children }: {
  title: string; sub?: ReactNode; icon?: string; err?: string; msg?: string; children: ReactNode;
}) {
  return (
    <div className="auth">
      <div className="box adm-card">
        <div className="logo"><span className="adm-logo" role="img" aria-label="MyAVSpace" data-testid="admin-signin-logo" /> <span className="chip adm-chip"><LucideIcon name="shield-check" size={13} /> MAVS Admin</span></div>
        <h2 className="adm-h"><span className="qz-ico adm-ico"><LucideIcon name={icon} size={20} /></span>{title}</h2>
        {sub && <p className="mut small" style={{ margin: "6px 0 14px" }}>{sub}</p>}
        {err && <p className="flash err" role="alert">{err}</p>}
        {msg && <p className="flash ok" role="status">{msg}</p>}
        {children}
        <p className="note">Administrator access only. Every sign-in and admin action is recorded.</p>
      </div>
    </div>
  );
}
