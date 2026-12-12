// Visual mock of the freelancer dashboard for local engineering QA (no network, no accounts, no deployment).
// Builds one static page from the SAME stylesheets the app loads (demo.css, globals.css, fhome.css) and markup that
// mirrors src/app/FreelancerHome.tsx and the freelancer branch of src/app/page.tsx, filled with fictional data.
// It is not a render of the React component: after changing the component, update the markup here too.
// Then screenshots it with Playwright at phone, tablet and desktop widths in light and dark themes, and runs layout
// checks (no horizontal overflow, 4px corners on boxes/tiles/chips/buttons, brand colour on primary actions).
// Usage: node tests/mock/freelancer-home.mjs [outdir]    (needs Playwright and a Chromium/Chrome install)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(process.argv[2] ?? join(ROOT, "shots/freelancer-home"));
mkdirSync(OUT, { recursive: true });
const css = ["src/app/demo.css", "src/app/globals.css", "src/app/fhome.css"].map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");

const today = "2026-12-14";
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const cal = () => {
  const m0 = new Date(2026, 11, 1); const days = 31;
  const booked = new Set(["2026-12-16", "2026-12-17", "2026-12-22"]); const offer = new Set(["2026-12-19"]);
  const marks = new Map([["2026-12-24", "unavailable"], ["2026-12-25", "unavailable"], ["2026-12-28", "available"], ["2026-12-29", "available"]]);
  const cells = [...Array(m0.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  let h = "";
  for (let w = 0; w < cells.length / 7; w++) {
    h += "<tr>" + cells.slice(w * 7, w * 7 + 7).map((d) => {
      if (!d) return "<td></td>";
      const cls = [booked.has(d) ? "fh-booked" : offer.has(d) ? "fh-offer" : marks.get(d) ? `fh-${marks.get(d)}` : "", d === today ? "fh-today" : "", d < today ? "fh-past" : ""].filter(Boolean).join(" ");
      return `<td${cls ? ` class="${cls}"` : ""}>${Number(d.slice(8))}</td>`;
    }).join("") + "</tr>";
  }
  return h;
};

const glance = [["Next call", "Dec 16", false], ["Offers waiting", "2", true], ["Action required", "3", true], ["Unread notices", "5", false]];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Freelancer home (mock)</title><style>${css}</style></head><body>
<div class="app">
 <aside class="side"><div class="logo"><i></i>MyAVSpace <small>Pilot</small></div>
  <nav class="nav"><a href="#">Notifications</a><a class="on" href="#">Home</a><a href="#">Messages</a>
   <div class="nav-grp"><a href="#">Bulletin</a><a href="#">Tasks</a><a href="#">Classes</a><a href="#">Gigs</a><a href="#">Jobs</a></div>
   <a href="#">My Schedule</a><a href="#">Invoices</a><a href="#">History</a><a href="#">Skills quiz</a><a href="#">Profile</a><a href="#">Settings</a></nav>
  <div class="side-user"><span class="av" style="background:#7a3fd1">JR</span><div style="min-width:0"><b>Jordan Reyes</b><span>Freelancer</span></div></div></aside>
 <div>
  <header class="top"><div class="logo mlogo"><i></i>MyAVSpace</div><span class="ptitle">Home</span>
   <div class="who"><span class="av" style="background:#7a3fd1">JR</span><span class="nm"><b>Jordan Reyes</b><small>A1 — Audio Engineer</small></span><button class="so">Sign out</button></div></header>
  <main>
   <div class="head fh-head"><div><h1>Hi Jordan</h1><p class="sub">3 things need you</p></div></div>
   <div class="sim-note pilot-note">Pilot. Every company, person and show here is fictional.</div>
   <div class="fh" data-testid="freelancer-home">
    <nav class="fh-glance" aria-label="At a glance">
     ${glance.map(([l, v, hot]) => `<a href="#" class="fh-tile${hot ? " fh-hot" : ""}"><span class="fh-tile-l">${l}</span><b class="fh-tile-v">${v}</b></a>`).join("")}
    </nav>
    <div class="fh-main">
     <section class="box fh-next" data-testid="next-call"><div class="bh"><h2>Next call</h2><a class="small fh-more" href="#">Schedule</a></div>
      <div class="fh-next-body"><div class="fh-date" aria-hidden="true"><span>Wed</span><b>16</b><span>Dec</span></div>
       <div class="fh-next-info"><div class="fh-next-t"><b>Northwind Summit 2026 — General Session</b><span class="small mut">A1 — Audio Engineer</span></div>
        <div class="fh-next-when">Wed, Dec 16, 2026 · call 6:30 AM · 10 h</div><div class="small mut">Ballroom A · Lakeside Convention Center, Chicago</div></div></div>
      <div class="fh-change" role="status"><b>Call change waiting for your answer:</b> 5:00 AM, 12 h (load-in moved). <a href="#">Respond</a></div>
      <div class="fh-acts" style="margin-top:10px"><a class="btn sm pri" href="#">Open show</a><span class="small mut">+2 more confirmed</span></div></section>
     <section class="box sec"><div class="bh"><h2>Booking offers</h2><span class="chip fh-count fh-count-on">2</span><a class="small fh-more" href="#">Answer in Schedule</a></div>
      <div class="list"><a href="#" class="hrow"><span><b>Harbor Tech Expo</b><div class="small mut">V1 — Video Engineer · Sat, Dec 19, 2026 · call 8:00 AM · 9 h</div></span><span class="chip amber" style="text-transform:capitalize">Offer</span></a>
       <a href="#" class="hrow"><span><b>Evergreen Awards Gala</b><div class="small mut">A2 — Audio Technician · Wed, Jan 6, 2027 · call 2:00 PM · 8 h</div></span><span class="chip amber" style="text-transform:capitalize">Offer</span></a></div></section>
     <section class="box sec"><div class="bh"><h2>Action required</h2></div>
      <div class="list"><a href="#" class="hrow"><span><b>Confirm your travel</b><div class="small mut">Northwind Summit 2026 · Tue, Dec 15, 2026</div></span><span class="chip">task</span></a>
       <a href="#" class="hrow"><span><b>Submit hours</b><div class="small mut">Riverside Product Launch · Fri, Dec 11, 2026</div></span><span class="chip">hours</span></a>
       <a href="#" class="hrow"><span><b>Answer call change</b><div class="small mut">Northwind Summit 2026</div></span><span class="chip">change</span></a></div></section>
     <div class="grid g2 sec fh-pair">
      <section class="box"><div class="bh"><h2>Hours awaiting approval</h2><a class="small fh-more" href="#">Hours</a></div>
       <div class="list"><div class="hrow"><span><b>Riverside Product Launch</b><div class="small mut">Fri, Dec 11, 2026 · 11 h submitted</div></span><span class="chip amber" style="text-transform:capitalize">Waiting</span></div></div></section>
      <section class="box"><div class="bh"><h2>Invoices</h2><a class="small fh-more" href="#">All invoices</a></div>
       <div class="list"><a href="#" class="hrow"><span><b>INV-1042</b><div class="small mut">Tue, Dec 1, 2026 · paid Thu, Dec 10, 2026</div></span><span class="fh-acts"><b>$1,250.00</b><span class="chip green" style="text-transform:capitalize">paid</span></span></a>
        <a href="#" class="hrow"><span><b>INV-1047</b><div class="small mut">Sat, Dec 12, 2026</div></span><span class="fh-acts"><b>$880.00</b><span class="chip amber" style="text-transform:capitalize">sent</span></span></a></div>
       <p class="small mut" style="margin:8px 0 0">Pilot: invoices are recorded in the app only. Nothing is emailed or paid out.</p></section></div>
     <section class="box sec"><div class="bh"><h2>Gig applications</h2><a class="small fh-more" href="#">Find gigs</a></div>
      <div class="empty">You haven&apos;t applied to any gigs. <a href="#">Browse open gigs</a>.</div></section>
     <section class="sec"><div class="bh"><h2>Upcoming shows</h2><a class="small fh-more" href="#">All shows</a></div>
      <div class="cards"><a href="#" class="box evcard"><div class="row"><h3>Northwind Summit 2026</h3><span style="margin-left:auto"><span class="chip green" style="text-transform:capitalize">confirmed</span></span></div><div class="small">Wed, Dec 16, 2026 – Thu, Dec 17, 2026</div><div class="small mut">Lakeside Convention Center, Chicago</div></a>
       <a href="#" class="box evcard"><div class="row"><h3>Harbor Tech Expo</h3><span style="margin-left:auto"><span class="chip blue" style="text-transform:capitalize">staffing</span></span></div><div class="small">Sat, Dec 19, 2026</div><div class="small mut">Pier 9 Hall, Seattle</div></a></div></section>
    </div>
    <aside class="fh-side" aria-label="Calendar, profile and verification">
     <section class="box"><div class="bh"><h2>December 2026</h2><a class="small fh-more" href="#">Calendar</a></div>
      <table class="fh-cal"><thead><tr>${DOW.map((d) => `<th>${d[0]}</th>`).join("")}</tr></thead><tbody>${cal()}</tbody></table>
      <div class="fh-legend small mut"><span><i class="fh-k fh-booked"></i>Confirmed</span><span><i class="fh-k fh-offer"></i>Offer</span><span><i class="fh-k fh-available"></i>Available</span><span><i class="fh-k fh-unavailable"></i>Unavailable</span></div>
      <a class="btn sm fh-wide" href="#">Set availability</a></section>
     <section class="box sec"><div class="bh"><h2>Profile</h2><a class="small fh-more" href="#">Open</a></div>
      <div class="fh-prog"><div class="fh-ring" style="--pct:72"><b>72%</b></div><ul><li><a href="#">Add portfolio</a></li><li><a href="#">Add certifications</a></li><li><a href="#">Add availability</a></li></ul></div>
      <p class="small mut" style="margin:8px 0 0">Completion isn&apos;t verification.</p></section>
     <section class="box sec"><div class="bh"><h2>Get verified</h2><a class="small fh-more" href="#">Quizzes</a></div>
      <div class="list"><div class="hrow fh-quiz"><span><b>A1</b><div class="small mut">Self-reported</div></span><span class="fh-acts"><a class="btn sm" href="#">Take quiz</a><a class="btn sm" href="#">Get evaluated</a><a class="btn sm ghost" href="#">Study</a></span></div>
       <div class="hrow fh-quiz"><span><b>V1</b><div class="small mut">Quiz passed</div></span><span class="fh-acts"><a class="btn sm" href="#">Get evaluated</a><a class="btn sm ghost" href="#">Study</a></span></div></div></section>
    </aside>
   </div>
  </main></div></div></body></html>`;
const page = join(OUT, "freelancer-home.html");
writeFileSync(page, html);

const req = createRequire(import.meta.url);
let pw;
try { pw = req("playwright"); } catch { pw = req(process.env.PLAYWRIGHT_PATH ?? "/opt/node22/lib/node_modules/playwright"); }
const browser = await pw.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}: ${m}`); fail += c ? 0 : 1; };
for (const [name, width] of [["phone", 390], ["tablet", 820], ["desktop", 1366]]) {
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
    const p = await ctx.newPage();
    await p.goto("file://" + page);
    await p.evaluate((t) => document.documentElement.setAttribute("data-app-theme", t), theme);
    const r = await p.evaluate(() => {
      const de = document.documentElement;
      const sel = ".fh .box, .fh-tile, .fh .chip, .fh .btn, .fh .empty, .fh-change, .fh-date";
      const radii = [...document.querySelectorAll(sel)].map((e) => getComputedStyle(e).borderTopLeftRadius);
      const pri = document.querySelector(".fh .btn.pri"); const tile = document.querySelector(".fh-tile");
      const tiles = [...document.querySelectorAll(".fh-tile")].map((e) => Math.round(e.getBoundingClientRect().top));
      const main = document.querySelector(".fh-main").getBoundingClientRect(); const side = document.querySelector(".fh-side").getBoundingClientRect();
      return { overflow: de.scrollWidth - de.clientWidth, radii: [...new Set(radii)], pri: getComputedStyle(pri).backgroundColor,
        tileRows: new Set(tiles).size, sideBelow: side.top >= main.bottom - 1, tileBg: getComputedStyle(tile).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        linkBlue: [...document.querySelectorAll(".fh a")].filter((e) => getComputedStyle(e).color === "rgb(0, 0, 238)").length,
        rowDeco: [...new Set([...document.querySelectorAll(".fh a.hrow")].map((e) => getComputedStyle(e).textDecorationLine))],
        nextGap: Math.round(document.querySelector(".fh-next").nextElementSibling.getBoundingClientRect().top - document.querySelector(".fh-next").getBoundingClientRect().bottom) };
    });
    const tag = `${name} ${width}px ${theme}`;
    ok(r.overflow <= 0, `${tag}: no horizontal overflow (${r.overflow}px)`);
    ok(r.radii.length === 1 && r.radii[0] === "4px", `${tag}: 4px corners on boxes, tiles, chips, buttons (${r.radii.join(",")})`);
    ok(r.pri === "rgb(130, 8, 201)", `${tag}: primary action is brand #8208C9 (${r.pri})`);
    ok(r.tileRows === (width <= 860 ? 2 : 1), `${tag}: glance tiles in ${width <= 860 ? "2 rows" : "1 row"} (${r.tileRows})`);
    ok(width <= 860 ? r.sideBelow : !r.sideBelow, `${tag}: side column ${width <= 860 ? "stacks below" : "sits beside"} the main column`);
    ok(r.rowDeco.length === 1 && r.rowDeco[0] === "none", `${tag}: list rows are not underlined links (${r.rowDeco.join(",")})`);
    ok(r.linkBlue === 0, `${tag}: no browser-default blue links (${r.linkBlue})`);
    ok(r.nextGap >= 12, `${tag}: space between the next-call card and the next section (${r.nextGap}px)`);
    await p.screenshot({ path: join(OUT, `freelancer-home-${name}-${theme}.png`), fullPage: true });
    await ctx.close();
  }
}
await browser.close();
console.log(`--- ${fail} failure(s); screenshots in ${OUT}`);
process.exit(fail ? 1 : 0);
