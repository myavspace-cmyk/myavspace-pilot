import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, root));

test("Mic's shared illustration is a WebP asset", async () => {
  const image = await read("public/assistants/mic.webp");
  assert.equal(image.toString("ascii", 0, 4), "RIFF");
  assert.equal(image.toString("ascii", 8, 12), "WEBP");
});

test("both assistants use the shared decorative Mic character", async () => {
  const voice = (await read("src/app/VoiceAssistant.tsx")).toString();
  const metered = (await read("src/app/MeteredAssistant.tsx")).toString();
  assert.match(voice, /src="\/assistants\/mic\.webp"/);
  assert.match(voice, /alt="" aria-hidden="true"/);
  assert.match(metered, /import \{ AssistantCharacter \} from "\.\/VoiceAssistant"/);
});
