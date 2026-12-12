// Loopback-only URL check shared by the workflow parser and the tests.
export function checkLocalUrl(raw) {
  let u; try { u = new URL(raw); } catch { throw new Error("Integration URL is not a valid URL"); }
  if (u.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) || !/^\d+$/.test(u.port)
      || u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash)
    throw new Error("Refusing to run: integration URL must be http://127.0.0.1:<port> (loopback, no credentials, no path)");
  return u.origin;
}
