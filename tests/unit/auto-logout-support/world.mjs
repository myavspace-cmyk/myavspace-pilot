// In-memory auth server and database answers.
import { AsyncLocalStorage } from "node:async_hooks";
export const SESSION_COOKIE = "sb-test-auth-token";
export const world = { sessions: new Map(), admins: new Set(), adminGate: "ok", adminLookupFails: false, authDown: false, calls: [], n: 0 };
export const reset = () => { Object.assign(world, { adminGate: "ok", adminLookupFails: false, authDown: false, calls: [], n: 0 }); world.sessions.clear(); world.admins.clear(); };
export const USER = "3f2a9c11-0000-4000-8000-000000000001";
/** Signs someone in and returns their session cookie value: an unsigned token shaped like Supabase's. */
export function signIn(userId = USER, at = Date.now()) {
  const sid = `s${++world.n}`;
  world.sessions.set(sid, userId);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64({ sub: userId, session_id: sid, iat: Math.floor(Date.now() / 1000), amr: [{ method: "password", timestamp: Math.floor(at / 1000) }] })}.x`;
}
const sidOf = (token) => { try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url")).session_id; } catch { return null; } };

export function client({ getAll, setAll }) {
  const token = () => getAll().find((c) => c.name === SESSION_COOKIE)?.value;
  const user = () => { const id = world.sessions.get(sidOf(token() ?? "")); return id ? { id, email: "kim@example.com" } : null; };
  return {
    auth: {
      getUser: async () => ({ data: { user: user() }, error: null }),
      getSession: async () => ({ data: { session: token() ? { access_token: token() } : null }, error: null }),
      signOut: async ({ scope = "global" } = {}) => {
        world.calls.push(["signOut", scope]);
        if (world.authDown) return { error: { message: "fetch failed" } };
        const sid = sidOf(token() ?? ""), id = world.sessions.get(sid);
        for (const [s, u] of [...world.sessions]) if (s === sid || (scope === "global" && u === id)) world.sessions.delete(s);
        setAll([{ name: SESSION_COOKIE, value: "", options: { path: "/", maxAge: 0 } }]);
        return { error: null };
      },
    },
    rpc: async (fn) => {
      world.calls.push(["rpc", fn]);
      const isAdmin = world.admins.has(user()?.id);
      if (fn === "my_admin") return world.adminLookupFails ? { data: null, error: { message: "down" } } : { data: isAdmin ? [{ role: "super_admin", state: "ok" }] : [], error: null };
      if (fn === "my_account_state") return { data: [{ approval: "approved", blocked: false, suspended_until: null }], error: null };
      if (fn === "feature_gate") return { data: "ok", error: null };
      if (fn === "admin_gate") return { data: isAdmin ? world.adminGate : "not_admin", error: null };
      return { data: null, error: null };
    },
  };
}
/** The cookies of the request being handled, for next/headers. */
export const requestCookies = new AsyncLocalStorage();
