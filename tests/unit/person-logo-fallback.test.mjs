import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("independent freelancers and verified Super Admins receive the platform mark", async () => {
  const shell = await read("src/app/Shell.tsx");
  const brand = await read("src/app/Brand.tsx");
  const header = await read("src/app/HeaderLogo.tsx");
  assert.match(shell, /adm\?\.role === "super_admin" && adm\.state === "ok"/);
  assert.match(shell, /memberships.length === 0 && \(isFreelancer \|\| platformAdmin\)/);
  assert.match(brand, /if \(showPlatformLogo\)/);
  assert.match(brand, /brand.kind === "company" \? brand.name : "Workspace"/);
  assert.match(header, /showPlatformLogo \|\| isPlatformBrand\) \? <PlatformLogo/);
  assert.match(header, /header-brand-name/);
});

test("missing person photos use a silhouette without initials", async () => {
  const avatar = await read("src/app/PersonAvatar.tsx");
  const profile = await read("src/app/pro/ProfileView.tsx");
  assert.match(avatar, /<PersonSilhouette \/>/);
  assert.match(profile, /<PersonSilhouette \/>/);
  assert.doesNotMatch(avatar, /initials\(/i);
  assert.doesNotMatch(profile, /pro-initials/);
});
