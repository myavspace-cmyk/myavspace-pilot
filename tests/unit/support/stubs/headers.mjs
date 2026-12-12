// next/headers for unit tests: cookies come from globalThis.__TEST_COOKIES__ ({ name: value }); writes are recorded there too.
const jar = {
  get: (n) => { const v = (globalThis.__TEST_COOKIES__ ?? {})[n]; return v === undefined ? undefined : { name: n, value: v }; },
  getAll: () => Object.entries(globalThis.__TEST_COOKIES__ ?? {}).map(([name, value]) => ({ name, value })),
  has: (n) => (globalThis.__TEST_COOKIES__ ?? {})[n] !== undefined,
  set: (n, v) => { globalThis.__TEST_COOKIES__ = { ...(globalThis.__TEST_COOKIES__ ?? {}), [n]: v }; },
  delete: (n) => { const c = { ...(globalThis.__TEST_COOKIES__ ?? {}) }; delete c[n]; globalThis.__TEST_COOKIES__ = c; },
};
export async function cookies() { return jar; }
export async function headers() { return new Map(); }
