import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../../" + path, import.meta.url), "utf8");

test("company without a logo gets the MyAVSpace wordmark in navigation and header", async () => {
  const shell = await read("src/app/Shell.tsx");
  const brand = await read("src/app/Brand.tsx");
  const header = await read("src/app/HeaderLogo.tsx");
  assert.match(shell, /const headerCompanyLogo = brand\?\.kind === "company" \? brand\.logoUrl : null/);
  assert.match(shell, /brand \?\? PLATFORM/);
  assert.match(brand, /: <PlatformTile \/>/);
  assert.doesNotMatch(header, /account-favicon/);
  assert.match(header, /<PlatformLogo darkInk=\{darkInk\}/);
});

test("missing person photos use a silhouette without initials", async () => {
  const avatar = await read("src/app/PersonAvatar.tsx");
  const profile = await read("src/app/pro/ProfileView.tsx");
  assert.match(avatar, /<PersonSilhouette \/>/);
  assert.match(profile, /<PersonSilhouette \/>/);
  assert.doesNotMatch(avatar, /initials\(/i);
  assert.doesNotMatch(profile, /pro-initials/);
});
