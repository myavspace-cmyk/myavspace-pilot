// Password lock for the click-through demo (mavs-demo.vercel.app).
// The password lives in the mavs-demo project's DEMO_PASSWORD env var, never here.
// Any user name works; only the password is checked. No password set = locked.
export const config = { matcher: "/:path*" };

export default function middleware(request) {
  const expected = process.env.DEMO_PASSWORD;
  const auth = request.headers.get("authorization") || "";
  if (expected && auth.startsWith("Basic ")) {
    try {
      const decoded = atob(auth.slice(6));
      const pass = decoded.slice(decoded.indexOf(":") + 1);
      if (pass === expected) return; // let the page load
    } catch {}
  }
  return new Response("This demo is password protected.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="MAVS demo", charset="UTF-8"', "Cache-Control": "no-store" },
  });
}
