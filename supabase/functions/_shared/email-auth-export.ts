// Supabase Auth uses Go templates. Only the fixed tokens below are inserted into exported HTML.
import { designEscape, emailButton, emailFrame, normalizeEmailDesign } from "./email-design.ts";
export const AUTH_EMAILS = {
  confirmation: ["Confirm your email", "Welcome to MyAVSpace. Confirm this email address to finish setting up your account.", "Confirm email", "If you didn't sign up, you can ignore this email."],
  magic_link: ["Your sign-in link", "Use this button to sign in to MyAVSpace. The link works once and expires soon.", "Sign in to MyAVSpace", "If you didn't ask to sign in, ignore this email."],
  recovery: ["Reset your password", "Someone asked to reset your MyAVSpace password. Use this button to choose a new one.", "Reset password", "If you didn't ask for this, ignore this email. Your password stays the same."],
  invite: ["You're invited to MyAVSpace", "You've been invited to MyAVSpace. Accept to set up your account.", "Accept invitation", "If you weren't expecting this, you can ignore it."],
  email_change: ["Confirm your new email", "Confirm the change to your MyAVSpace email from %%AUTH_EMAIL%% to %%AUTH_NEW_EMAIL%%.", "Confirm change", "If you didn't request this change, contact support."],
  reauthentication: ["Your verification code", "Enter this code in MyAVSpace to confirm it's you.", "", "If you didn't ask for a code, change your password."],
} as const;
export type AuthEmailKey = keyof typeof AUTH_EMAILS;
export function exportAuthEmail(key: AuthEmailKey, raw: unknown, appUrl: string): string {
  const d = normalizeEmailDesign(raw);
  const [title, body, button, note] = AUTH_EMAILS[key];
  const content = `<p style="font-size:20px;font-weight:700;margin:0 0 12px">${designEscape(title)}</p>` +
    `<p style="margin:0 0 16px">${designEscape(body)}</p>` +
    (button ? emailButton(d, button, "https://auth-placeholder.invalid/confirm") :
      '<p style="font:700 28px monospace;letter-spacing:4px">%%AUTH_TOKEN%%</p>') +
    `<p style="color:${d.muted};font-size:13px">${designEscape(note)}</p>`;
  const footer = "This is a security email from MyAVSpace sent to %%AUTH_EMAIL%%. It can't be turned off." +
    (button ? '<br>If the button does not work, copy this link into your browser:<br>%%AUTH_URL%%' : "");
  return emailFrame(d, { appUrl, name: "MyAVSpace", preheader: title, content, footer })
    .replace(/\{/g, "&#123;").replace(/\}/g, "&#125;")
    .replaceAll("https://auth-placeholder.invalid/confirm", "{{ .ConfirmationURL }}")
    .replaceAll("%%AUTH_URL%%", "{{ .ConfirmationURL }}").replaceAll("%%AUTH_EMAIL%%", "{{ .Email }}")
    .replaceAll("%%AUTH_NEW_EMAIL%%", "{{ .NewEmail }}").replaceAll("%%AUTH_TOKEN%%", "{{ .Token }}");
}
