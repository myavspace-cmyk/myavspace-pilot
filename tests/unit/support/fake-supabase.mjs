// Minimal stand-in for the Supabase client used by server components: from(table) returns a chainable builder that
// resolves to the fixture for that table; rpc(name) resolves to the fixture for that function. Records every call.
export function fakeSupabase({ tables = {}, rpc = {}, user = { id: "u1" }, storage = {}, functions = {} } = {}) {
  const calls = [];
  const from = (table) => {
    const b = {};
    for (const m of ["select", "eq", "neq", "in", "is", "gte", "lte", "gt", "lt", "order", "limit", "range", "maybeSingle", "single", "or", "not"])
      b[m] = (...a) => { calls.push([table, m, ...a]); return b; };
    b.then = (res, rej) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(res, rej);
    return b;
  };
  const auth = { getUser: async () => ({ data: { user }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) };
  // storage.from(bucket).createSignedUrl / functions.invoke: fixtures keyed by method or function name.
  const st = { from: (bucket) => ({ createSignedUrl: (path, exp) => { calls.push(["storage", bucket, "createSignedUrl", path, exp]);
    return Promise.resolve(storage.createSignedUrl ?? { data: { signedUrl: `https://signed.test/${bucket}/${path}` }, error: null }); },
    createSignedUrls: (paths, exp) => { calls.push(["storage", bucket, "createSignedUrls", paths, exp]); return Promise.resolve({ data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${bucket}/${path}`, error: null })), error: null }); } }) };
  const fn = { invoke: (name, opts) => { calls.push(["functions", name, opts]); return Promise.resolve(functions[name] ?? { data: { ok: true }, error: null }); } };
  return { auth, from, storage: st, functions: fn, rpc: (name, args) => { calls.push(["rpc", name, args]); return Promise.resolve(rpc[name] ?? { data: null, error: null }); }, calls };
}
