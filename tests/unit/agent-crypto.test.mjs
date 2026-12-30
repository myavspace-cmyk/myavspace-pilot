import { test } from "node:test";
import assert from "node:assert/strict";
import { seal, unseal, hash, equalSecret } from "../../src/lib/agent-crypto.ts";
test("tokens are authenticated, purpose-bound and opaque", () => {
  const key = Buffer.alloc(32,1), other = Buffer.alloc(32,2);
  const token = seal({ jwt: "private-session", grant: "g" },key,"access-token");
  assert.ok(!token.includes("private-session"));
  assert.deepEqual(unseal(token,key,"access-token"),{ jwt: "private-session", grant: "g" });
  assert.equal(unseal(token,other,"access-token"),null);
  assert.equal(unseal(token,key,"authorization-code"),null);
  const b = Buffer.from(token,"base64url"); b[b.length-1] ^= 1;
  assert.equal(unseal(b.toString("base64url"),key,"access-token"),null);
  assert.ok(equalSecret(hash("verifier"),hash("verifier")));
  assert.ok(!equalSecret(hash("verifier"),hash("other")));
});
