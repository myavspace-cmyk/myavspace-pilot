// Appearance bridge between the page and the MyAVSpace Android app (a Trusted Web Activity, see android/).
//
// Android stops a background app from opening activities, so the app can't reopen Chrome on its own when the page
// reports a switch. Instead:
//   1. postMessage (Chrome 115+) keeps the app's saved mode in step with the page, so the next launch has the right
//      bar colors. Protocol version 1, plain strings so both sides validate them strictly:
//        app -> page   "mavs-appearance-hello/1"          carries the MessagePort to reply on (first message only)
//        page -> app   "mavs-appearance/1 <mode> <path>"  mode: light | dark | system; path: same-origin, no query
//   2. Right after the person saves a theme in Settings (while their tap still counts as user activation), the page
//      opens the app's appearance link. Chrome is in front, so Android lets it start the app, which then reopens the
//      Trusted Web Activity with the new colors from a foreground activity.
//   3. If the bars still don't match (Chrome blocked the link, or the save took too long), the app says so:
//        app -> page   "mavs-appearance-pending/1 <mode>"
//      and the page shows an "Apply to navigation bar" button, a plain link to the same appearance link. Tapping it is
//      a fresh user action, so Chrome lets it open the app. The app decides by the scheme the running TWA was started
//      with, not the saved mode, so the order of the report and the link doesn't matter.
// The hello can arrive before React hydrates, so an inline script in the root layout (EARLY_CAPTURE_SCRIPT) queues
// the port, and the bridge takes it over. The app also re-sends the hello until it gets a reply.
// Only a hello from the page's own origin is answered. Nothing but the mode and a path without query crosses over.
// In a normal browser tab or the installed web app there is no hello, so all of this stays idle.
// The Java side is android/app/src/main/java/com/myavspace/app/AppearancePolicy.java.

export const TWA_HELLO = "mavs-appearance-hello/1";
export const TWA_MESSAGE_PREFIX = "mavs-appearance/1";
export const TWA_PENDING_PREFIX = "mavs-appearance-pending/1";
export const TWA_PACKAGE = "com.myavspace.app";          // placeholder package name, see android/README.md
export const TWA_APPEARANCE_SCHEME = "myavspace-app";
export const APPEARANCE_FORM_ID = "prefs-appearance";
export type BridgeMode = "light" | "dark" | "system";

// Same-origin path, no query, no fragment, no scheme-relative "//", printable URL characters only.
const PATH = /^\/(?!\/)[A-Za-z0-9\-._~%!$&'()*+,;=:@\/]{0,511}$/;
// Pages that handle sign-in, sign-up, password reset, invitations, unsubscribe links or API calls are never reopened:
// reloading them could replay a one-time link or callback. The app opens the start page instead.
const NO_RELAUNCH = /^\/(?:auth|login|signup|forgot-password|reset-password|mavs-admin|unsubscribe|api)(?:\/|$)/;
const MODES: readonly BridgeMode[] = ["light", "dark", "system"];

export const bridgeMode = (choice: string | null | undefined): BridgeMode =>
  choice === "light" || choice === "dark" ? choice : "system";

/** The path to send: the page's path only (its query is dropped), or "/" when it isn't safe to reopen. */
export const relaunchPath = (pathname: string): string =>
  PATH.test(pathname) && !NO_RELAUNCH.test(pathname) ? pathname : "/";

export const appearanceMessage = (mode: BridgeMode, pathname: string): string =>
  `${TWA_MESSAGE_PREFIX} ${mode} ${relaunchPath(pathname)}`;

/** Link that opens the app's appearance activity (Chrome intent syntax), carrying only the mode and a safe path. */
export const appearanceIntentUrl = (mode: BridgeMode, pathname: string): string =>
  `intent://appearance?mode=${mode}&path=${encodeURIComponent(relaunchPath(pathname))}` +
  `#Intent;scheme=${TWA_APPEARANCE_SCHEME};package=${TWA_PACKAGE};end`;

// Mirror of AppearancePolicy.parse, kept for the shared test vectors.
export function parseAppearanceMessage(message: unknown): { mode: BridgeMode; path: string } | null {
  if (typeof message !== "string" || message.length > 600) return null;
  const parts = message.split(" ");
  if (parts.length !== 3 || parts[0] !== TWA_MESSAGE_PREFIX) return null;
  const [, mode, path] = parts;
  if (!(MODES as readonly string[]).includes(mode) || !PATH.test(path) || NO_RELAUNCH.test(path)) return null;
  return { mode: mode as BridgeMode, path };
}

/** The app's "bars don't match yet" message, or null. */
export function parsePendingMessage(message: unknown): BridgeMode | null {
  if (typeof message !== "string" || message.length > 60) return null;
  const parts = message.split(" ");
  return parts.length === 2 && parts[0] === TWA_PENDING_PREFIX && (MODES as readonly string[]).includes(parts[1]) ? parts[1] as BridgeMode : null;
}

// Runs before React (inline in the root layout, with the CSP nonce). Queues the app's hello port so a hello that
// arrives before hydration isn't lost. Same rules as the bridge: own origin, exact text, a port.
export const EARLY_CAPTURE_SCRIPT =
  `(function(){var q=window.__mavsTwaPorts=window.__mavsTwaPorts||[];addEventListener("message",function(e){` +
  `if(e.origin===location.origin&&e.data===${JSON.stringify(TWA_HELLO)}&&e.ports&&e.ports[0])q.push(e.ports[0]);});})();`;

type BridgeWindow = Pick<Window, "addEventListener" | "removeEventListener"> & {
  location: Pick<Location, "origin" | "pathname" | "search" | "assign">;
  __mavsTwaPorts?: MessagePort[];
  navigator?: { userActivation?: { isActive: boolean } };
};
type BridgeDocument = Pick<Document, "addEventListener" | "removeEventListener">;

/** How long after a Settings theme save the page may open the app to apply the new bar colors. */
export const APPLY_WINDOW_MS = 10_000;

/**
 * `onPending` receives the apply link when the app says the bars don't show the current mode yet, and null when that
 * no longer holds (the mode changed again, or the bridge closed).
 */
export function connectAppearanceBridge(win: BridgeWindow, doc: BridgeDocument | null, currentChoice: () => string | null,
  now: () => number = Date.now, onPending: (link: string | null) => void = () => {}) {
  let port: MessagePort | null = null;
  let sent: string | null = null;
  let savedAt = -Infinity;
  const message = () => appearanceMessage(bridgeMode(currentChoice()), win.location.pathname);
  const send = (force: boolean) => {
    if (!port) return;
    const m = message();
    const mode = m.split(" ")[1];
    if (!force && mode === sent) return;
    const changed = sent !== null && mode !== sent;
    sent = mode;
    if (changed) onPending(null);       // an older "pending" no longer applies
    port.postMessage(m);
    // A switch the person just saved in Settings: open the app so it can reopen Chrome with the new colors.
    // Only while their tap still counts as user activation (Chrome requires it to open an app from a link).
    const active = win.navigator?.userActivation ? win.navigator.userActivation.isActive : true;
    if (changed && now() - savedAt <= APPLY_WINDOW_MS && active) {
      savedAt = -Infinity;
      win.location.assign(appearanceIntentUrl(mode as BridgeMode, win.location.pathname));
    }
  };
  const attach = (p: MessagePort) => {
    if (port === p) return;
    port = p;
    sent = null;                       // a new channel (launch or relaunch) gets the current mode once
    p.onmessage = (e: MessageEvent) => {
      if (e.data === TWA_HELLO) { send(true); return; }   // a repeated hello on the port
      const pending = parsePendingMessage(e.data);
      // Only for the mode this page shows now; a stale one (from before another switch) is ignored.
      if (pending && pending === sent) onPending(appearanceIntentUrl(pending, win.location.pathname));
    };
    send(true);
  };
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== win.location.origin || event.data !== TWA_HELLO || !event.ports?.[0]) return;
    attach(event.ports[0]);
  };
  const onSubmit = (event: Event) => {
    const form = event.target as { id?: string } | null;
    if (form?.id === APPEARANCE_FORM_ID) savedAt = now();
  };
  win.addEventListener("message", onMessage as EventListener);
  doc?.addEventListener("submit", onSubmit, true);
  const early = win.__mavsTwaPorts;
  if (early?.length) attach(early[early.length - 1]);   // the hello came before hydration
  return {
    report: () => send(false),
    dispose: () => {
      win.removeEventListener("message", onMessage as EventListener);
      doc?.removeEventListener("submit", onSubmit, true);
      if (port) port.onmessage = null;
      port = null;
      onPending(null);
    },
  };
}
