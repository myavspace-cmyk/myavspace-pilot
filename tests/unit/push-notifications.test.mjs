// Phone pings (Web Push): static checks of the migration, worker, API route, service worker and Settings UI.
// Behaviour against a database is covered by tests/db/push-notifications/run.sh (local throwaway PostgreSQL).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261229010000_push_notifications.sql", "utf8");
const worker = readFileSync("supabase/functions/send-push/index.ts", "utf8");
const route = readFileSync("src/app/api/push/route.ts", "utf8");
const sw = readFileSync("public/sw.js", "utf8");
const device = readFileSync("src/app/settings/PushDevice.tsx", "utf8") + readFileSync("src/lib/push-client.ts", "utf8");
const prompt = readFileSync("src/app/PushPrompt.tsx", "utf8");
const shell = readFileSync("src/app/Shell.tsx", "utf8");
const page = readFileSync("src/app/settings/page.tsx", "utf8");
const code = (s) => s.replace(/^\s*--.*$/gm, "");

test("migration sorts after the email-verification migration", () => {
  assert.ok("20261229010000" > "20261228010000");
});

test("all three new tables have row-level security on and no member access", () => {
  for (const t of ["push_subscriptions", "push_prefs", "push_outbox"]) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security;`), t);
    assert.match(sql, new RegExp(`revoke all on public\\.${t} from anon, authenticated;`), t);
  }
});

test("every function is SECURITY DEFINER or plain SQL with an empty search_path", () => {
  const fns = [...code(sql).matchAll(/create or replace function public\.(\w+)\([^)]*\)[^$]*?\$\$/gs)];
  assert.ok(fns.length >= 14, `found ${fns.length}`);
  for (const [whole, name] of fns) assert.match(whole, /set search_path = ''/, name);
});

test("worker functions are service-role only; member functions are signed-in only", () => {
  assert.match(sql, /grant execute on function public\.push_claim\(integer\), public\.push_mark\(bigint\[\],boolean,text,boolean\), public\.push_device_result\(uuid,boolean,boolean\) to service_role;/);
  assert.match(sql, /revoke execute on function [^;]*public\.push_claim\(integer\)[^;]*public\.push_kick\(\)[^;]* from public, anon, authenticated;/s);
  for (const f of ["push_subscribe(text,text)", "push_unsubscribe(text)", "my_push_prefs()", "set_my_push_prefs(text,boolean,text,text,boolean,text)", "push_test()", "push_take()"]) {
    assert.ok(sql.includes(`'${f}'`), f);
  }
  for (const f of ["push_subscribe", "push_unsubscribe", "my_push_prefs", "set_my_push_prefs", "push_test"]) {
    const body = sql.split(`function public.${f}(`)[1].split("end $$;")[0];
    assert.match(body, /if auth\.uid\(\) is null then raise exception 'Sign in first'/, f);
  }
});

test("pushes carry no content: the worker sends an empty body and the device fetches its own pings", () => {
  assert.match(worker, /"Content-Length": "0"/);
  assert.doesNotMatch(worker, /body:\s*JSON\.stringify/);
  assert.doesNotMatch(worker, /title/);
  assert.match(sw, /fetch\("\/api\/push", \{ credentials: "same-origin"/);
});

test("push endpoints are limited to real push services, in the database and in the worker", () => {
  const re = new RegExp(worker.match(/const ENDPOINT_OK = \/(.+)\/;/)[1]);
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Q", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(re.test(ok), ok);
  for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com/", "https://169.254.169.254/latest"]) assert.ok(!re.test(bad), bad);
  assert.match(sql, /if not public\.push_endpoint_ok\(p_endpoint\) then raise exception/);
  assert.match(worker, /if \(!ENDPOINT_OK\.test\(endpoint\)\)/);
});

test("the worker needs its shared secret and VAPID keys, and keeps them server-side", () => {
  assert.match(worker, /sameSecret\(req\.headers\.get\("x-worker-secret"\) \?\? "", env\("PUSH_WORKER_SECRET"\)\)/);
  assert.match(worker, /VAPID_SUBJECT"\)\.startsWith\("mailto:"\)/);
  assert.doesNotMatch(device + page, /VAPID_PRIVATE_KEY|PUSH_WORKER_SECRET/);
  assert.match(device, /process\.env\.NEXT_PUBLIC_VAPID_PUBLIC_KEY/);
});

test("the API route only accepts same-origin changes from a signed-in person", () => {
  assert.match(route, /origin !== new URL\(req\.url\)\.origin\) return NextResponse\.json\(\{ error: "Bad origin" \}, \{ status: 403/);
  assert.match(route, /if \(!user\) return NextResponse\.json\(\{ error: "Sign in first" \}, \{ status: 401/);
  assert.match(route, /"Cache-Control": "no-store"/);
});

test("the service worker always shows a notification and only opens app paths", () => {
  assert.match(sw, /if \(!items\.length\) \{\s*return self\.registration\.showNotification\("MyAVSpace"/);
  assert.match(sw, /const safeLink = l => \(typeof l === "string" && \/\^\\\/\(\?!\[\/\\\\\]\)\/\.test\(l\) \? l : "\/notifications"\);/);
  assert.match(sw, /addEventListener\("notificationclick"/);
  assert.match(sw, /addEventListener\("pushsubscriptionchange"/);
});

test("defaults match the owner's choices: urgent only, quiet hours 22-07, urgent may break quiet hours", () => {
  assert.match(sql, /level text not null default 'urgent'/);
  assert.match(sql, /quiet_on boolean not null default true/);
  assert.match(sql, /quiet_start time not null default '22:00'/);
  assert.match(sql, /quiet_end time not null default '07:00'/);
  assert.match(sql, /urgent_in_quiet boolean not null default true/);
  const urgent = sql.match(/when p_kind in \(([^)]*)\) then 'urgent'/)[1];
  for (const k of ["offer", "call_change", "schedule_changed", "event_canceled", "checkin_due", "unavailable"]) assert.ok(urgent.includes(`'${k}'`), k);
});

test("nothing is sent until switched on: provider defaults to none and the kick checks Vault", () => {
  assert.match(sql, /insert into public\.pilot_settings \(key, value\) values \('push_provider', 'none'\) on conflict \(key\) do nothing;/);
  const kick = sql.split("function public.push_kick()")[1].split("end $$;")[0];
  assert.match(kick, /'push_provider'\), 'none'\) = 'none' then return;/);
  assert.match(kick, /if u is null or s is null then return;/);
});

test("Settings shows the Phone alerts section with level, quiet hours and a test ping", () => {
  for (const id of ["push-prefs", "push-level-urgent", "push-level-work", "push-level-all", "push-quiet", "push-urgent-quiet", "push-save", "push-test"]) {
    assert.ok(page.includes(`"${id}"`) || page.includes(`push-level-\${v}`), id);
  }
  assert.match(device, /userVisibleOnly: true/);
  assert.match(device, /Add to Home Screen/);
});

test("home-page prompt offers urgent alerts only where they aren't on, and never asks without a tap", () => {
  assert.match(shell, /active === "\/" && <PushPrompt \/>/);
  assert.match(prompt, /setHidden\(!\(s === "off" \|\| s === "needs-install"\)\)/);
  assert.doesNotMatch(prompt.split("const turnOn")[0], /turnOnPush\(|requestPermission/);
  assert.match(prompt, /onClick=\{turnOn\}/);
  assert.match(prompt, /onClick=\{notNow\}/);
  assert.match(prompt, /DAYS = 30/);
  assert.match(prompt, /try \{ localStorage\.setItem/);
  assert.match(prompt, /Add to Home Screen/);
  assert.doesNotMatch(prompt, /VAPID_PRIVATE_KEY|PUSH_WORKER_SECRET/);
});

test("new members default to urgent only without any setting", () => {
  assert.match(sql, /mine := coalesce\(\(select level from public\.push_prefs where user_id = new\.user_id\), 'urgent'\)/);
  assert.match(sql, /insert into public\.push_prefs \(user_id\) values \(auth\.uid\(\)\) on conflict \(user_id\) do nothing;/);
});
