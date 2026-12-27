// Appearance bridge between the page and the MyAVSpace Android app (a Trusted Web Activity, see android/).
//
// The app can't change Chrome's system bars from inside a running page, so on an in-app Light / Dark / System switch
// the page tells the app the new mode, and the app relaunches the Trusted Web Activity with that color scheme.
// Protocol, version 1 (plain strings, so both sides can validate them strictly):
//   app -> page   "mavs-appearance-hello/1"            first message; it carries the MessagePort to reply on
//   page -> app   "mavs-appearance/1 <mode> <path>"    mode: light | dark | system; path: this page, same origin
// The page only answers a hello from its own origin (the app speaks as the site's origin through Digital Asset
// Links `use_as_origin`), and the message carries nothing but the mode and a path. In a normal browser tab or the
// installed web app there is no hello, so this does nothing. The Java side is android/.../AppearancePolicy.java.

export const TWA_HELLO = "mavs-appearance-hello/1";
export const TWA_MESSAGE_PREFIX = "mavs-appearance/1";
export type BridgeMode = "light" | "dark" | "system";

// Same-origin path with an optional query, no fragment, no scheme-relative "//", printable URL characters only.
const PATH = /^\/(?!\/)[A-Za-z0-9\-._~%!$&'()*+,;=:@\/?]{0,511}$/;
const MODES: readonly BridgeMode[] = ["light", "dark", "system"];

export const bridgeMode = (choice: string | null | undefined): BridgeMode =>
  choice === "light" || choice === "dark" ? choice : "system";

export const safeBridgePath = (path: string): string => (PATH.test(path) ? path : "/");

export const appearanceMessage = (mode: BridgeMode, path: string): string =>
  `${TWA_MESSAGE_PREFIX} ${mode} ${safeBridgePath(path)}`;

// Mirror of AppearancePolicy.parse, kept for the shared test vectors.
export function parseAppearanceMessage(message: unknown): { mode: BridgeMode; path: string } | null {
  if (typeof message !== "string" || message.length > 600) return null;
  const parts = message.split(" ");
  if (parts.length !== 3 || parts[0] !== TWA_MESSAGE_PREFIX) return null;
  const [, mode, path] = parts;
  if (!(MODES as readonly string[]).includes(mode) || !PATH.test(path)) return null;
  return { mode: mode as BridgeMode, path };
}

type BridgeWindow = Pick<Window, "addEventListener" | "removeEventListener"> & { location: Pick<Location, "origin" | "pathname" | "search"> };

// Waits for the app's hello, then reports the current mode and again on every in-app switch (call `report`).
export function connectAppearanceBridge(win: BridgeWindow, currentChoice: () => string | null) {
  let port: MessagePort | null = null;
  let sent: string | null = null;
  const report = () => {
    if (!port) return;
    const message = appearanceMessage(bridgeMode(currentChoice()), win.location.pathname + win.location.search);
    const mode = message.split(" ")[1];
    if (mode === sent) return;   // the app only cares about mode changes
    sent = mode;
    port.postMessage(message);
  };
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== win.location.origin || event.data !== TWA_HELLO || !event.ports?.[0]) return;
    port = event.ports[0];
    sent = null;                 // a new channel (fresh launch or relaunch) gets the current mode once
    report();
  };
  win.addEventListener("message", onMessage as EventListener);
  return { report, dispose: () => { win.removeEventListener("message", onMessage as EventListener); port = null; } };
}
