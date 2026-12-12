// Reads `supabase status -o env` on stdin and prints ONLY the three allow-listed settings as INT_* lines for
// $GITHUB_ENV. No eval, no other keys. The URL must be plain http on loopback with a port, no credentials, no path.
import { checkLocalUrl } from "./local-url.mjs";
let input = ""; for await (const c of process.stdin) input += c;
const want = { API_URL: "INT_API_URL", ANON_KEY: "INT_ANON_KEY", SERVICE_ROLE_KEY: "INT_SERVICE_KEY" };
const out = {};
for (const line of input.split("\n")) {
  const m = /^([A-Z_]+)="?([A-Za-z0-9._:\/=+-]{1,2048})"?$/.exec(line.trim());
  if (m && want[m[1]]) out[want[m[1]]] = m[2];
}
for (const k of Object.values(want)) if (!out[k]) { console.error(`missing ${k}`); process.exit(1); }
checkLocalUrl(out.INT_API_URL);
for (const [k, v] of Object.entries(out)) console.log(`${k}=${v}`);
