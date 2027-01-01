// The small part of next/server the proxy and routes use.
const parse = (h) => new Map((h ?? "").split(/;\s*/).filter(Boolean).map((p) => { const i = p.indexOf("="); return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))]; }));
const list = (m) => [...m].map(([name, value]) => ({ name, value }));
export class NextRequest extends Request {
  constructor(url, init = {}) {
    super(url, init);
    const jar = parse(init.headers?.cookie);
    this.jar = jar;
    Object.defineProperty(this, "cookies", { value: { get: (n) => jar.has(n) ? { name: n, value: jar.get(n) } : undefined, getAll: () => list(jar), set: (n, v) => jar.set(n, v), delete: (n) => jar.delete(n) } });
    this.nextUrl = Object.assign(new URL(url), { clone() { return new URL(this.href); } });
  }
}
export class NextResponse extends Response {
  constructor(body, init) {
    super(body, init);
    const jar = new Map();
    this.jar = jar;
    this.cookies = { set: (name, value, options) => jar.set(name, { name, value, ...options }), getAll: () => [...jar.values()] };
  }
  static next() { const r = new NextResponse(null); r.isNext = true; return r; }
  static redirect(url, init) { return new NextResponse(null, { status: init?.status ?? 307, headers: { location: String(url) } }); }
  static json(data, init) { return new NextResponse(JSON.stringify(data), { ...init, headers: { "content-type": "application/json", ...init?.headers } }); }
}
