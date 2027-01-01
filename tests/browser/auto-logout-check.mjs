// Auto logout in a real browser: the open-page timer, several tabs, reopening the app and the Settings control.
// Runs entirely on this computer: the real components, proxy and routes with an in-memory auth server. No deployment,
// account or network is used, and time is simulated, so "4 hours" takes a moment.
//   node --experimental-strip-types --no-warnings --import ./tests/unit/support/register.mjs tests/browser/auto-logout-check.mjs
// CHROME=/path/to/chrome uses an installed browser instead of Playwright's. Screenshots go to shots/.
(await import("node:module")).register("../unit/auto-logout-support/hooks.mjs", import.meta.url);
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co"; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test";
const { handle, loadApp } = await import("../unit/auto-logout-support/browser.mjs");
const { world, reset, USER, SESSION_COOKIE, signIn } = await import("../unit/auto-logout-support/world.mjs");
const L = await import("../../src/lib/auto-logout.ts");
const app = await loadApp();
const require = createRequire(import.meta.url), ts = require("typescript"), ROOT = resolve(import.meta.dirname, "../..");
mkdirSync(join(ROOT, "shots"), { recursive: true });

// --- A small bundle of the real components.
const ENTRY = `const {createElement:h}=require("react"),{createRoot}=require("react-dom/client");const P=window.PROPS,el=[];
if(P.timer)el.push(h(require("@/app/AutoLogout").default,{key:"t",...P.timer}));
if(P.picker)el.push(h(require("@/app/settings/AutoLogoutPicker").default,{key:"p",...P.picker}));
if(P.signIn)el.push(h(require("@/app/SignedOutNotice").default,{key:"s"}));
createRoot(document.getElementById("root")).render(el);`;
const mods = new Map();
function add(file) {
  if (mods.has(file)) return file;
  mods.set(file, "");
  let src = readFileSync(file, "utf8");
  if (file.endsWith("settings/actions.ts")) src = `exports.setAutoLogout=async(v)=>{const r=await fetch("/test/set-auto-logout",{method:"POST",body:v,redirect:"manual"});return r.json()};`;
  else if (/\.tsx?$/.test(file)) src = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  mods.set(file, src.replace(/\brequire\((["'])([^"']+)\1\)/g, (_, _q, s) => `require(${JSON.stringify(find(s, file))})`));
  return file;
}
function find(s, from) {
  if (s.endsWith(".css")) return "css";
  if (!s.startsWith(".") && !s.startsWith("@/")) return add(createRequire(from).resolve(s));
  const base = s.startsWith("@/") ? join(ROOT, "src", s.slice(2)) : resolve(dirname(from), s);
  return add(["", ".tsx", ".ts", ".js"].map((e) => base + e).find((p) => existsSync(p) && statSync(p).isFile()));
}
const entry = ENTRY.replace(/require\("([^"]+)"\)/g, (_, s) => `require(${JSON.stringify(find(s, join(ROOT, "src/app/x.tsx")))})`);
const bundle = `var process={env:{NODE_ENV:"production"}};var M={css:function(){},${[...mods].map(([k, v]) => `${JSON.stringify(k)}:function(module,exports,require){${v}\n}`).join(",\n")}},C={};
function R(k){if(C[k])return C[k].exports;var m=C[k]={exports:{}};M[k](m,m.exports,R);return m.exports}(function(require){${entry}})(R);`;
const css = ["demo.css", "globals.css", "tokens.css", "typography.css", "auto-logout.css"].map((f) => readFileSync(join(ROOT, "src/app", f), "utf8")).join("\n");

// --- The app: every request goes through the real proxy.
let offline = false;
const page = (path, cookies, search) => {
  const signedIn = cookies.get(SESSION_COOKIE), admin = world.admins.has(USER), props = {};
  const choice = L.effectiveChoice(cookies.get(L.autoLogoutCookie(USER))?.value, !admin);
  if (signedIn) { const at = L.signedInAt(signedIn.value); props.timer = { uid: USER, minutes: L.savedMinutes(choice), admin, fresh: at !== null && Date.now() - at < 300_000 }; }
  if (path === "/settings") props.picker = { initial: choice, uid: USER, offAllowed: !admin };
  const login = path === "/login" || path === "/mavs-admin/login"; if (login) { props.signIn = true; delete props.timer; }
  return `<!doctype html><html lang="en" data-app-theme="light"><meta name="viewport" content="width=device-width"><style>${css}</style><body><div class="app" style="display:block"><main><h1>${login ? "Sign in" : path}</h1>
<p id="msg">${L.logoutMessage(new URLSearchParams(search).get("reason")) ?? ""}</p><input id="note"><form action="/auth/signout" method="post"><button id="signout">Sign out</button></form><div id="root"></div></main></div>
<script>window.PROPS=${JSON.stringify(props)}</script><script src="/bundle.js"></script></body></html>`;
};
const server = createServer(async (q, r) => {
  const origin = `http://${q.headers.host}`, u = new URL(q.url, origin);
  if (u.pathname === "/bundle.js") return r.setHeader("content-type", "text/javascript").end(bundle);
  if (u.pathname === "/favicon.ico") return r.writeHead(204).end();
  if (offline) return q.socket.destroy();
  let body = ""; for await (const c of q) body += c;
  const x = await handle(app, { path: q.url, method: q.method, cookie: q.headers.cookie ?? "", body: body || undefined, origin });
  r.setHeader("set-cookie", x.set.map((c) => `${c.name}=${encodeURIComponent(c.value)}; Path=/${c.maxAge !== undefined ? `; Max-Age=${c.maxAge}` : ""}; SameSite=Lax`));
  r.setHeader("cache-control", "no-store");
  if (x.location) return r.writeHead(x.status, { location: x.location }).end();
  if (x.next) return r.setHeader("content-type", "text/html").end(page(u.pathname, x.cookies, u.search));
  r.writeHead(x.status, { "content-type": "application/json" }).end(x.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const B = `http://127.0.0.1:${server.address().port}`;

// --- Simulated time, moved together for the browser and the server.
const realNow = Date.now.bind(Date); let skew = 0; Date.now = () => realNow() + skew;
const MIN = 60_000;
let fails = 0;
const chk = (name, ok, extra = "") => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra ? `  (${extra})` : ""}`); };
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--no-sandbox"] });
const errors = [];
async function device({ choice, ageMin = 10, admin = false, width = 900 } = {}) {
  reset(); offline = false; skew = 0; if (admin) world.admins.add(USER);
  const ctx = await browser.newContext({ viewport: { width, height: 760 } });
  const cookies = [{ name: SESSION_COOKIE, value: signIn(USER, Date.now() - ageMin * MIN), url: B }];
  if (choice) cookies.push({ name: L.autoLogoutCookie(USER), value: choice, url: B }, { name: L.LAST_ACTIVE_COOKIE, value: String(Date.now()), url: B });
  await ctx.addCookies(cookies);
  await ctx.clock.install({ time: new Date(Date.now()) });
  const d = { ctx,
    tab: async (path = "/") => { const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); await p.goto(B + path); return p; },
    // wait: time passes with the page running. sleep: the device was asleep, and everything wakes at once.
    wait: async (min) => { for (let left = min * MIN; left > 0; left -= 30_000) { const s = Math.min(left, 30_000); skew += s; await ctx.clock.runFor(s); } },
    sleep: async (min) => { skew += min * MIN; await ctx.clock.fastForward(min * MIN); },
    signedIn: () => world.sessions.size > 0 };
  return d;
}
const shown = (p, id, timeout = 4000) => p.getByTestId(`session-${id}`).waitFor({ timeout }).then(() => true, () => false);
const gone = (p, id) => p.getByTestId(`session-${id}`).waitFor({ state: "detached", timeout: 4000 }).then(() => true, () => false);
const at = async (p, re) => { for (let i = 0; i < 60; i++) { if (re.test(p.url())) return true; await settle(100); } return false; };
const settle = (ms = 250) => new Promise((ok) => setTimeout(ok, ms));
const open = async (d, path) => { const p = await d.tab(path); await d.ctx.clock.runFor(400); await p.getByTestId("session-continue").click(); await gone(p, "reopen"); return p; };
const shot = (p, n) => p.screenshot({ path: join(ROOT, "shots", `auto-logout-${n}.png`) });

try {
  { // Reopening
    const d = await device(); const p = await d.tab("/schedule"); await d.ctx.clock.runFor(400);
    chk("Reopen: You're still logged in, with Continue session and Log out", await shown(p, "reopen") && /You're still logged in/.test(await p.getByTestId("session-reopen").innerText()) && await p.getByRole("button", { name: "Log out" }).isVisible());
    await shot(p, "reopen"); await p.keyboard.press("Escape"); await settle();
    chk("Reopen: Escape doesn't skip the question", await p.getByTestId("session-reopen").isVisible());
    await p.getByTestId("session-continue").click();
    chk("Reopen: Continue needs no password and stays on the same page", await gone(p, "reopen") && p.url().endsWith("/schedule") && d.signedIn());
    await p.goto(B + "/settings"); await d.ctx.clock.runFor(800); await settle();
    chk("Reopen: not asked again on the next page", await p.getByTestId("session-reopen").count() === 0);
    const q = await d.tab("/"); await settle(); await d.ctx.clock.runFor(800); await settle();
    chk("Reopen: not asked in a second tab while the app is open", await q.getByTestId("session-reopen").count() === 0);
    await d.ctx.close();
  }
  { const d = await device(); const p = await d.tab(); const q = await d.tab(); await d.ctx.clock.runFor(400); await shown(p, "reopen"); await shown(q, "reopen");
    await p.getByTestId("session-continue").click(); chk("Reopen: continuing in one tab answers for the others", await gone(q, "reopen")); await d.ctx.close(); }
  { const d = await device(); const p = await d.tab(); await d.ctx.clock.runFor(400); await p.getByTestId("session-logout").click();
    chk("Reopen: Log out goes to sign-in and ends the session", await at(p, /\/login/) && !d.signedIn()); await p.goto(B + "/settings"); chk("After logout: the app needs normal sign-in", /\/login/.test(p.url())); await d.ctx.close(); }
  { const d = await device(); const p = await d.tab(); await d.ctx.clock.runFor(400); world.sessions.clear(); await p.getByTestId("session-continue").click();
    chk("Reopen: if the session ended meanwhile, Continue goes to sign-in", await at(p, /\/login/)); await d.ctx.close(); }
  { const d = await device(); const p = await d.tab(); await d.ctx.clock.runFor(400); offline = true; await p.getByTestId("session-continue").click();
    chk("Reopen: with no connection, says so and keeps asking", await p.getByText("Couldn't reach MyAVSpace").isVisible({ timeout: 2000 }).catch(() => false) || await p.getByText("Couldn't reach MyAVSpace").waitFor({ timeout: 2000 }).then(() => true, () => false)); await d.ctx.close(); }
  { const d = await device({ ageMin: 0 }); const p = await d.tab(); await d.ctx.clock.runFor(800); await settle();
    chk("Just signed in: no question", await p.getByTestId("session-reopen").count() === 0); await d.ctx.close(); }
  { const d = await device({ choice: "30" }); const p = await open(d); await p.close(); skew += 31 * MIN; const q = await d.ctx.newPage(); await q.goto(B + "/");
    chk("Reopened after the limit: normal sign-in, no question", /\/login\?reason=inactive/.test(q.url()) && !d.signedIn()); await d.ctx.close(); }

  // Inactivity
  for (const [c, min] of [["15", 15], ["30", 30], ["60", 60], ["240", 240]]) {
    const d = await device({ choice: c }); const p = await open(d);
    await d.wait(min - 1.5); await settle(); const quiet = await p.getByTestId("session-warn").count() === 0 && d.signedIn();
    await d.wait(0.75); const warned = await shown(p, "warn"); if (c === "15") await shot(p, "warning");
    await d.wait(1); const out = await at(p, /\/login\?reason=inactive/);
    chk(`${L.AUTO_LOGOUT_LABEL[c]}: warns in the last minute, then logs out`, quiet && warned && out && !d.signedIn(), JSON.stringify({ quiet, warned, out }));
    if (c === "15") chk("The sign-in page says why", /no activity/.test(await p.locator("#msg").innerText()));
    await d.ctx.close();
  }
  { const d = await device({ choice: "15" }); const p = await open(d); let ok = true;
    for (let i = 0; i < 4; i++) { await d.wait(10); await p.locator("#note").press("a"); await settle(60); ok &&= d.signedIn(); }
    chk("Typing keeps the session open past the limit", ok && !/login/.test(p.url()));
    await p.goto(B + "/settings"); chk("...and the server agrees", p.url().endsWith("/settings"));
    await d.wait(14.5); await shown(p, "warn"); await p.mouse.move(200, 200); await settle(100);
    chk("The warning waits for an answer: moving the mouse doesn't close it", await p.getByTestId("session-warn").isVisible()); await p.getByTestId("session-stay").click(); await gone(p, "warn"); await d.wait(5); await settle();
    chk("Stay logged in restarts the time", d.signedIn() && p.url().endsWith("/settings")); await d.ctx.close(); }
  { const d = await device({ choice: "15" }); const p = await open(d); await d.sleep(60); await p.mouse.move(50, 50).catch(() => {}); 
    chk("Device asleep past the limit: waking and touching it doesn't extend the session", await at(p, /\/login\?reason=inactive/) && !d.signedIn()); await d.ctx.close(); }
  { const d = await device({ choice: "off" }); const p = await open(d); await d.sleep(60 * 24); await settle();
    chk("Off: still logged in a day later", d.signedIn() && await p.getByTestId("session-warn").count() === 0 && !/login/.test(p.url())); await d.ctx.close(); }

  // Tabs
  { const d = await device({ choice: "15" }); const p = await open(d), q = await d.tab("/schedule");
    await d.wait(10); await q.locator("#note").press("a"); await settle(); await d.wait(10); await settle();
    chk("Tabs: activity in one keeps the other open", d.signedIn() && !/login/.test(p.url()) && !/login/.test(q.url()));
    await d.wait(6); chk("Tabs: inactivity logs out every tab", await at(p, /\/login/) && await at(q, /\/login/) && !d.signedIn()); await d.ctx.close(); }
  { const d = await device(); const p = await open(d), q = await d.tab("/schedule"); await settle(); await p.locator("#signout").click(); await at(p, /\/login/);
    chk("Tabs: Sign out in one takes the other to sign-in", await at(q, /\/login/)); await d.ctx.close(); }
  { const d = await device(); const p = await open(d), q = await d.tab("/login"); await settle(500);
    chk("Tabs: visiting the sign-in page while signed in logs nobody out", !/login/.test(p.url()) && d.signedIn()); await q.close(); await d.ctx.close(); }

  // Settings
  { const d = await device(); const p = await open(d, "/settings"), q = await d.tab("/schedule");
    const labels = (await p.getByTestId("auto-logout").locator("label").allInnerTexts()).map((s) => s.trim());
    chk("Settings: 15 minutes, 30 minutes, 1 hour, 4 hours, Off", labels.join("|") === "15 minutes|30 minutes|1 hour|4 hours|Off" && await p.getByTestId("auto-logout-off").isChecked(), labels.join("|"));
    await p.getByTestId("auto-logout-15").click(); await p.getByText("Saved. You'll be logged out after 15 minutes").waitFor({ timeout: 3000 }); await shot(p, "settings");
    await p.reload(); chk("Settings: saved as soon as it's picked, kept after a reload", await p.getByTestId("auto-logout-15").isChecked());
    await p.close(); await d.wait(16); chk("Settings: the new time applies to tabs that were already open", await at(q, /\/login/) && !d.signedIn()); await d.ctx.close(); }
  { const d = await device({ admin: true, width: 390 }); const p = await open(d, "/settings"); await settle();
    chk("Settings, administrator: no Off; 4 hours until they choose", await p.getByTestId("auto-logout-off").count() === 0 && await p.getByTestId("auto-logout-240").isChecked()); await shot(p, "settings-admin-phone");
    await d.sleep(241); chk("Administrator: logged out after 4 hours without choosing", await at(p, /\/login/) && !d.signedIn()); await d.ctx.close(); }
  chk("No page errors", errors.length === 0, errors.join("; "));
} finally { await browser.close(); server.close(); }
console.log(fails ? `\n${fails} failed` : "\nAll passed"); process.exit(fails ? 1 : 0);
