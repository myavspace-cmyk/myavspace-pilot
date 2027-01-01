import { client } from "./world.mjs";
import { cookies } from "./next-headers.mjs";
export async function createClient() {
  const jar = await cookies();
  return client({ getAll: () => jar.getAll(), setAll: (list) => list.forEach((c) => jar.set(c.name, c.value, c.options)) });
}
