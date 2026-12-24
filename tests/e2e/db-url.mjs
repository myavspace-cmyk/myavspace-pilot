// Reads `supabase status -o env` on stdin and prints INT_DB_URL for $GITHUB_ENV: the throwaway stack's Postgres URL, used
// only by the schema-parity check. Must be postgresql:// on loopback with a port (its built-in local password is the
// CLI's fixed development default, not a secret, and is masked anyway).
let input = ""; for await (const c of process.stdin) input += c;
const m = /^DB_URL="?(postgres(?:ql)?:\/\/[^"\s]+)"?$/m.exec(input);
if (!m) { console.error("missing DB_URL"); process.exit(1); }
const u = new URL(m[1]);
if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || !/^\d+$/.test(u.port)) { console.error("Refusing: DB_URL must be loopback with a port"); process.exit(1); }
if (process.env.GITHUB_ACTIONS && u.password) console.log(`::add-mask::${decodeURIComponent(u.password)}`);
console.log(`INT_DB_URL=${m[1]}`);
