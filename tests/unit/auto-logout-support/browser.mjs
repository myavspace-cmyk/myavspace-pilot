// One browser's cookie jar, sending requests through the real proxy and, when it lets them through, the real routes.
// Used by the unit tests and by the browser check (tests/browser/auto-logout-check.mjs).
import { NextRequest } from "next/server";
import { requestCookies, SESSION_COOKIE, signIn, USER } from "./world.mjs";

const ORIGIN = "http://app.test";
export async function loadApp() {
  const { proxy } = await import("../../../src/proxy.ts");
  const activity = await import("../../../src/app/api/session-activity/route.ts");
  const signout = await import("../../../src/app/auth/signout/route.ts");
  const { setAutoLogout } = await import("../../../src/app/settings/actions.ts");
  return { proxy, activity, signout, setAutoLogout };
}
/** Handles one request. Returns { status, location, body, next, set } where set lists the cookies to store. */
export async function handle(app, { path, method = "GET", cookie = "", body, origin = ORIGIN }) {
  const req = new NextRequest(origin + path, { method, headers: { cookie }, ...(body ? { body } : {}) });
  const gate = await app.proxy(req);
  const set = [...gate.cookies.getAll()];
  if (!gate.isNext) return { status: gate.status, location: gate.headers.get("location")?.replace(origin, ""), set };
  const store = { get: req.cookies.get, getAll: req.cookies.getAll, set: (name, value, options) => { req.cookies.set(name, value); set.push({ name, value, ...options }); } };
  return requestCookies.run(store, async () => {
    const p = req.nextUrl.pathname;
    let res = null;
    if (p === "/api/session-activity") res = await app.activity[method](req);
    else if (p === "/auth/signout" && method === "POST") res = await app.signout.POST(req);
    else if (p === "/test/set-auto-logout") return { status: 200, body: JSON.stringify(await app.setAutoLogout(body)), set };
    if (!res) return { status: 200, next: true, cookies: store, set };
    return { status: res.status, location: res.headers.get("location")?.replace(origin, ""), body: await res.text(), set };
  });
}
export class Browser {
  constructor(app) { this.app = app; this.jar = new Map(); }
  signIn(userId = USER, at = Date.now()) { this.jar.set(SESSION_COOKIE, signIn(userId, at)); return this; }
  async go(path, method = "GET", body) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ");
    const r = await handle(this.app, { path, method, cookie, body });
    for (const c of r.set) if (c.maxAge === 0) this.jar.delete(c.name); else this.jar.set(c.name, c.value);
    return r;
  }
  async choose(v) { return JSON.parse((await this.go("/test/set-auto-logout", "POST", v)).body); }
}
