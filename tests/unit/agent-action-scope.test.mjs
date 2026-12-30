import { test } from "node:test";
import assert from "node:assert/strict";
import { agentConfig, authorizationParams } from "../../src/lib/agent-oauth-policy.ts";
const c = agentConfig("https://app.example.com","https://chatgpt.com/oauth/client.json","https://chatgpt.com/connector_platform_oauth_redirect");
const p = () => new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: c.redirectUri,
  resource: c.resource, state: "state", code_challenge: "a".repeat(43), code_challenge_method: "S256", scope: "myavspace:read" });
test("action scope must be explicitly requested with read scope", () => {
  const q = p();
  assert.deepEqual(authorizationParams(q,c).scopes,["myavspace:read"]);
  q.set("scope","myavspace:read myavspace:act");
  assert.deepEqual(authorizationParams(q,c).scopes,["myavspace:read","myavspace:act"]);
  for (const scope of ["myavspace:act","myavspace:read myavspace:admin","myavspace:read myavspace:act myavspace:act"]) {
    q.set("scope",scope); assert.equal(authorizationParams(q,c),null);
  }
});
