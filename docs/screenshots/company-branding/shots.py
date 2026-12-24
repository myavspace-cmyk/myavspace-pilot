#!/usr/bin/env python3
"""Screenshots of the REAL Shell renders for company branding.

Input: the HTML that tests/unit/company-branding.render.test.mjs renders from src/app/Shell.tsx. Either a GitHub
Actions log of the "Unit tests" job (lines "RENDER-HTML brand-<name> <base64>") or a folder written with RENDER_OUT=.
The page is wrapped exactly as src/app/layout.tsx does (<html data-app-theme> + demo.css, globals.css, typography.css;
Shell itself imports fx.css) and photographed at desktop 1280x800 and mobile 390x844 with Chromium.
The only substitution: the app's own logo path (/api/company-logo/<company>?v=<n>) is served with sample-logo.png.

  python3 shots.py <repo> <ci-log-or-render-dir> <out-dir>
"""
import base64, os, re, sys
from playwright.sync_api import sync_playwright

REPO, SRC, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))
css = "".join(open(f"{REPO}/src/app/{f}").read() for f in ("demo.css", "globals.css", "typography.css", "fx.css"))
# Files from public/ are inlined (a page loaded with set_content can't read file:// URLs).
css = re.sub(r"url\(/brand/([^)]+)\)", lambda m: "url(data:image/%s;base64,%s)" % (
    "png" if m.group(1).endswith(".png") else "webp", base64.b64encode(open(f"{REPO}/public/brand/{m.group(1)}", "rb").read()).decode()), css)

pages = {}
if os.path.isdir(SRC):
    for f in sorted(os.listdir(SRC)):
        if f.startswith("brand-") and f.endswith(".html"):
            pages[f[6:-5]] = open(os.path.join(SRC, f)).read()
else:
    for m in re.finditer(r"RENDER-HTML brand-(\S+) ([A-Za-z0-9+/=]+)", open(SRC, errors="replace").read()):
        pages[m.group(1)] = base64.b64decode(m.group(2)).decode()
if not pages:
    sys.exit("no brand-* renders found")

# Which scenarios to photograph, and in which theme. Every scenario is rendered by the test; these are the ones shown.
SHOTS = [("flag-off", "light"), ("freelancer", "light"), ("production-admin", "light"), ("production-admin", "dark"),
         ("production-tech", "light"), ("labor-no-logo", "light"), ("labor-no-logo", "dark"), ("planner", "light"),
         ("company-no-settings", "light"), ("light-colour", "light"), ("light-colour", "dark"), ("multi-company", "light"),
         ("mavs-admin-area", "light"), ("mavs-admin-elsewhere", "light")]
logo = open(os.path.join(HERE, "sample-logo.png"), "rb").read()
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
    for i, (name, theme) in enumerate(SHOTS, 1):
        if name not in pages:
            print("missing", name); continue
        doc = (f'<!doctype html><html lang="en" data-app-theme="{theme}"><head><meta charset="utf-8">'
               f'<meta name="viewport" content="width=device-width,initial-scale=1"><style>{css}</style></head>'
               f"<body>{pages[name]}</body></html>")
        # A page loaded with set_content has no origin, so the app's logo path is given a stand-in host here.
        doc = doc.replace('src="/api/company-logo/', 'src="https://app.test/api/company-logo/')
        for dev, vp in (("desktop", {"width": 1280, "height": 800}), ("mobile", {"width": 390, "height": 844})):
            pg = br.new_page(viewport=vp, device_scale_factor=1)
            pg.route("https://app.test/api/company-logo/**", lambda r: r.fulfill(status=200, content_type="image/png", body=logo))
            pg.route(re.compile(r"^https?://(?!app\.test/api/company-logo/).*"), lambda r: r.abort())
            pg.set_content(doc, wait_until="load")
            pg.wait_for_timeout(150)
            pg.screenshot(path=f"{OUT}/{i:02d}-{name}-{theme}-{dev}.jpg", type="jpeg", quality=82)
            pg.close()
    br.close()
print(len(pages), "renders;", "shots in", OUT)
