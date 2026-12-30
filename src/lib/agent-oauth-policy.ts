export const AGENT_SCOPE = "myavspace:read";
export const ACTION_SCOPE = "myavspace:act";
export const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
export const PKCE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export type AgentConfig = { origin: string; resource: string; clientId: string; redirectUri: string };
function httpsUrl(raw: string | undefined): URL | null {
  try {
    const u = new URL(raw ?? "");
    return u.protocol === "https:" && !u.username && !u.password && !u.hash && !u.search ? u : null;
  } catch { return null; }
}
export function agentConfig(origin: string, clientId: string | undefined, redirectUri: string | undefined): AgentConfig | null {
  const base = httpsUrl(origin), client = httpsUrl(clientId), redirect = httpsUrl(redirectUri);
  if (!base || base.pathname !== "/" || !client || !redirect || !clientId || !redirectUri
    || client.href !== clientId || redirect.href !== redirectUri) return null;
  return { origin: base.origin, resource: base.origin + "/api/agent/mcp", clientId, redirectUri };
}
export type Authorization = { client_id: string; redirect_uri: string; resource: string; state: string; code_challenge: string; scopes: string[] };
export function authorizationParams(p: URLSearchParams, c: AgentConfig): Authorization | null {
  const keys = ["response_type","client_id","redirect_uri","resource","state","code_challenge","code_challenge_method","scope"];
  if (keys.some(k => p.getAll(k).length > 1)) return null;
  const state = p.get("state") ?? "", challenge = p.get("code_challenge") ?? "";
  const scopes = (p.get("scope") ?? AGENT_SCOPE).split(" ");
  if (!(scopes.length === 1 && scopes[0] === AGENT_SCOPE) &&
    !(scopes.length === 2 && scopes[0] === AGENT_SCOPE && scopes[1] === ACTION_SCOPE)) return null;
  if (p.get("response_type") !== "code" || p.get("client_id") !== c.clientId
    || p.get("redirect_uri") !== c.redirectUri || p.get("resource") !== c.resource
    || p.get("code_challenge_method") !== "S256" || !PKCE_CHALLENGE.test(challenge)
    || !state || state.length > 512) return null;
  return { client_id: c.clientId, redirect_uri: c.redirectUri, resource: c.resource, state, code_challenge: challenge, scopes };
}
export function callbackUrl(c: AgentConfig, state: string, result: { code: string } | { error: string }): string {
  const u = new URL(c.redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("iss", c.origin);
  if ("code" in result) u.searchParams.set("code", result.code);
  else u.searchParams.set("error", result.error);
  return u.toString();
}
