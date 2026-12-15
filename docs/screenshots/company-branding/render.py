#!/usr/bin/env python3
"""Static renders of the app shell with company branding, for the PR screenshots.

Uses the branch's REAL stylesheets (demo.css, globals.css, typography.css, fx.css), the REAL brand CSS produced by
src/lib/brand.ts, and markup that mirrors Shell.tsx / Brand.tsx output. Not the running app: Next.js can't be built in
this environment (no package registry). Live screenshots come from the #49 local stack once it is unblocked."""
import base64, html, json, os, sys
from playwright.sync_api import sync_playwright

WT = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
css = "".join(open(f"{WT}/src/app/{f}").read() for f in ("demo.css", "globals.css", "typography.css", "fx.css"))
css = css.replace("url(/brand/", f"url(file://{WT}/public/brand/")
BCSS = json.load(open("/tmp/shots/brandcss.json"))
img = lambda p: "data:image/png;base64," + base64.b64encode(open(p, "rb").read()).decode()
LOGO_TP, LOGO_PL = img("/tmp/shots/logo-test-productions.png"), img("/tmp/shots/logo-test-planning.png")
ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/></svg>'


def brand_logo(b, where):
    cls = "logo mlogo brand-logo" if where == "top" else "logo brand-logo"
    if b["kind"] == "platform":
        return f'<div class="{cls}"><i></i>MyAVSpace{"<small>Pilot</small>" if where == "side" else ""}</div>'
    im = f'<img class="brand-img" src="{b["logo"]}" alt="">' if b.get("logo") else f'<span class="brand-mono">{b["mono"]}</span>'
    sl = f'<span class="brand-slogan">{html.escape(b["slogan"])}</span>' if b.get("slogan") and where == "side" else ""
    return f'<div class="{cls}">{im}<span class="brand-txt"><b class="brand-name">{html.escape(b["name"])}</b>{sl}</span></div>'


def brand_mark(b):
    if b["kind"] == "platform":
        return '<span class="brand-mark native" role="img" aria-label="MyAVSpace"></span>'
    im = f'<img class="brand-img" src="{b["logo"]}" alt="">' if b.get("logo") else f'<span class="brand-mono">{b["mono"]}</span>'
    return f'<span class="brand-mark">{im}<b class="brand-name">{html.escape(b["name"])}</b></span>'


def page(b, who, role, nav, active, home, theme):
    navh = "".join(f'<a class="{"on" if n == active else ""}">{ICON}{n}</a>' for n in nav)
    style = f'<style>{BCSS[b["color"]]}</style>' if b["kind"] == "company" and b.get("color") else ""
    wm = '<div class="wm-anchor"><span class="wm" aria-hidden="true"></span></div>' if home else ""
    days = "".join(f'<span class="d {c}">{d}</span>' for d, c in zip(range(1, 29), ([""] * 6 + ["confirmed", "", "sent", "", "", "confirmed", ""]) * 3))
    main = f'''<div class="head"><div><h1>{"Hi " + who.split()[0] if home else active}</h1><p class="sub">{"2 things need you" if home else "Upcoming calls"}</p></div>
      <a class="btn pri">New show</a></div>
      <div class="sim-note pilot-note">Pilot. Every company, person and show here is fictional.</div>
      <div class="grid g3 sec home-stats"><a class="box stat"><span class="small mut">Action required</span><b style="font-size:26px">2</b></a>
        <a class="box stat"><span class="small mut">Unread notices</span><b style="font-size:26px">5</b></a>
        <a class="box stat"><span class="small mut">Upcoming shows</span><b style="font-size:26px">3</b></a></div>
      <div class="tabs" style="margin-bottom:14px"><button class="on">This week</button><button>Next week</button><button>Month</button></div>
      <div class="grid g2"><section class="box sec"><div class="bh"><h2>Action required</h2></div>
        <div class="list"><a class="hrow"><span><b>Confirm crew for Northwind Summit</b><div class="small mut">Due Fri, Dec 18</div></span><span class="chip amber">sent</span></a>
        <a class="hrow"><span><b>Approve quote revision</b><div class="small mut">Lakeview Launch</div></span><span class="chip green">approved</span></a></div>
        <p style="margin-top:12px"><a class="btn pri sm">Review</a> <a class="btn sm">Later</a></p></section>
        <section class="box sec"><div class="bh"><h2>December</h2></div><div class="mcal">{"".join(f'<span class="dow">{d}</span>' for d in "SMTWTFS")}{days}</div></section></div>'''
    return f'''<!doctype html><html lang="en" data-app-theme="{theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>{css}</style></head><body>
<div class="app" data-brand="{b["kind"]}">{style}
<aside class="side">{brand_logo(b, "side")}<nav class="nav">{navh}</nav>
  <div class="side-user"><span class="av" style="background:#2f5bea">{"".join(w[0] for w in who.split()[:2])}</span><div style="min-width:0"><b>{who}</b><span>{role}</span></div></div>
  <div class="foot">Pilot. Every company, person and show is fictional. Billing is off.<form><button class="so" style="margin-top:10px">Sign out</button></form></div></aside>
<div><header class="top">{brand_logo(b, "top")}<span class="ptitle">{"Home" if home else active}</span>
  <div class="who">{brand_mark(b)}<a class="bell">🔔</a><span class="av" style="background:#2f5bea">{"".join(w[0] for w in who.split()[:2])}</span>
  <span class="nm"><b>{who}</b><small>{role}</small></span><form><button class="so">Sign out</button></form></div></header>
{wm}<main>{main}</main></div></div></body></html>'''


TP = {"kind": "company", "name": "Test Productions", "slogan": "Sound you can feel", "logo": LOGO_TP, "color": "#1f6feb"}
LAB = {"kind": "company", "name": "Test Labor", "slogan": "Crews on call", "mono": "TL", "color": "#0f7d53"}
PLN = {"kind": "company", "name": "Test Planning", "slogan": "Events, handled", "logo": LOGO_PL, "color": "#c2410c"}
NOB = {"kind": "company", "name": "Test Productions", "mono": "TP"}          # company without branding settings
NAT = {"kind": "platform"}
NAV_CO = ["Home", "Shows", "Schedule", "Crew", "Warehouse", "Team & invites", "Settings"]
NAV_FR = ["Home", "My Schedule", "Gigs", "Invoices", "Profile", "Settings"]
SCEN = [
    ("01-freelancer-home", NAT, "Riley Freelancer", "A1 Audio", NAV_FR, "Home", True, "light"),
    ("02-production-admin-home", TP, "Pat Producer", "Production Company", NAV_CO, "Home", True, "light"),
    ("03-production-labor-dept-schedule", TP, "Lee Coordinator", "Labor department", NAV_CO, "Schedule", False, "light"),
    ("04-production-warehouse-home", TP, "Wes Warehouse", "Warehouse", NAV_CO, "Home", True, "light"),
    ("05-labor-company-home", LAB, "Lou Labor", "Labor Provider", NAV_CO[:4] + NAV_CO[5:], "Home", True, "light"),
    ("06-event-planner-home", PLN, "Pia Planner", "Event Planner", ["Home", "Find AV Services", "Requests", "Team & invites", "Settings"], "Home", True, "light"),
    ("07-mavs-admin-home", NAT, "Morgan Admin", "MyAVSpace administrator", NAV_CO + ["MAVS Admin"], "Home", True, "light"),
    ("08-multi-company-member-home", NAT, "Dana Dual", "Production Company", NAV_CO, "Home", True, "light"),
    ("09-production-admin-home-dark", TP, "Pat Producer", "Production Company", NAV_CO, "Home", True, "dark"),
    ("10-company-without-branding-home", NOB, "Pat Producer", "Production Company", NAV_CO, "Home", True, "light"),
    ("11-labor-company-schedule-dark", LAB, "Lou Labor", "Labor Provider", NAV_CO[:4] + NAV_CO[5:], "Schedule", False, "dark"),
]
with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for name, b, who, role, nav, active, home, theme in SCEN:
        h = page(b, who, role, nav, active, home, theme)
        fn = f"{OUT}/{name}.html"; open(fn, "w").write(h)
        for vp, (w, hgt) in (("desktop", (1440, 900)), ("mobile", (390, 844))):
            pg = br.new_page(viewport={"width": w, "height": hgt}, device_scale_factor=1 if vp == "desktop" else 2)
            pg.goto(f"file://{fn}"); pg.wait_for_timeout(150)
            pg.screenshot(path=f"{OUT}/{name}-{vp}.png")
            pg.close()
        print(name)
    br.close()
