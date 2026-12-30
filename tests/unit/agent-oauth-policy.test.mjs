import { test } from "node:test";
import assert from "node:assert/strict";
import { agentConfig, authorizationParams, callbackUrl, AGENT_SCOPE } from "../../src/lib/agent-oauth-policy.ts";
const c = agentConfig("https://app.example.com","https://chatgpt.com/oauth/client.json","https://chatgpt.com/connector_platform_oauth_redirect");
const params = () => new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: c.redirectUri,
  resource: c.resource, state: "opaque-state", code_challenge: "a".repeat(43), code_challenge_method: "S256", scope: AGENT_SCOPE });
test("only pinned HTTPS clients and exact resource are accepted", () => {
  assert.ok(c);
  assert.equal(agentConfig("http://app.example.com",c.clientId,c.redirectUri),null);
  assert.equal(agentConfig(c.origin,"https://evil.example/client?x=1",c.redirectUri),null);
  assert.ok(authorizationParams(params(),c));
  for (const [k,v] of [["client_id","https://evil.example/client"],["redirect_uri","https://evil.example/cb"],
    ["resource","https://evil.example"],["code_challenge_method","plain"],["scope","myavspace:write"]]) {
    const p = params(); p.set(k,v); assert.equal(authorizationParams(p,c),null,k);
  }
  const duplicate = params(); duplicate.append("state","other"); assert.equal(authorizationParams(duplicate,c),null);
});
test("callbacks stay on the registered redirect and include issuer and state", () => {
  const u = new URL(callbackUrl(c,"state",{ code: "code" }));
  assert.equal(u.origin + u.pathname,c.redirectUri);
  assert.equal(u.searchParams.get("iss"),c.origin);
  assert.equal(u.searchParams.get("state"),"state");
});
