// App intro: the MyAVSpace logo animation (public/brand/intro/logo-intro.mp4, 2.8 s, silent) shown once per visit
// when someone opens the site or the installed app. The installed app's launch screen already shows the finished
// logo (it is drawn from the app icon), so the intro opens on that same logo and carries on from it: it grows into
// place, the dot bounces and a light sweeps across. intro.css shows the same first frame from the first paint.
//
// It runs outside React so it starts before the page's JavaScript has loaded and React never has to know about it:
//  - INTRO_HEAD_SCRIPT (in <head>) decides whether to play and, if so, marks <html data-intro="play">. intro.css then
//    covers the page in white from the first paint, so the page never flashes before the intro.
//  - INTRO_BODY_SCRIPT (end of <body>) adds the video and a "Skip intro" button, and takes them away when the video
//    ends, fails, stalls, or the viewer taps or presses a key.
// Safety nets: intro.css fades the cover out by itself at 7 s even if no script runs again, and every step is wrapped
// so an error just ends the intro. Nothing is stored except one sessionStorage flag (no cookie, nothing sent).

import { OPEN_KEY, SEEN_KEY, SESSION_REOPEN_MS } from "./auto-logout-browser";

export const INTRO_SRC = "/brand/intro/logo-intro.mp4";
export const INTRO_SEEN_KEY = "mavs-intro-seen";
/** Sign-in, password, admin, unsubscribe and other utility pages never show the intro. */
export const INTRO_SKIP_PATHS = ["/auth", "/login", "/signup", "/forgot-password", "/reset-password", "/reset", "/verify", "/verify-email",
  "/accept", "/invite", "/mavs-admin", "/unsubscribe", "/api", "/account-status", "/maintenance", "/legal"];

export function introSkippedPath(path: string): boolean {
  return INTRO_SKIP_PATHS.some((p) => path === p || path.startsWith(p + "/"));
}

const HEAD = `(function(){try{
var d=document.documentElement,p=location.pathname,s=${JSON.stringify(INTRO_SKIP_PATHS)};
/* Cookie is a display hint only; the server verifies the session. */
if(d.hasAttribute&&d.hasAttribute("data-auth-cookie")){
  var returning=true;
  try{var open=sessionStorage.getItem(${JSON.stringify(OPEN_KEY)}),seen=Number(localStorage.getItem(${JSON.stringify(SEEN_KEY)}));
    returning=!open||!seen||Date.now()-seen>=${SESSION_REOPEN_MS}}catch(e){}
  if(p==="/"&&/(?:^|[?&])app_launch=1(?:&|$)/.test(location.search||""))returning=true;
  if(returning)d.setAttribute("data-session-launch","1");
  return;
}
/* Installed apps launch without the animated intro. */
if((window.matchMedia&&matchMedia("(display-mode: standalone)").matches)||navigator.standalone===true)return;
for(var i=0;i<s.length;i++){if(p===s[i]||p.indexOf(s[i]+"/")===0)return}
if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
var c=navigator.connection;if(c&&c.saveData)return;
if(sessionStorage.getItem(${JSON.stringify(INTRO_SEEN_KEY)}))return;
sessionStorage.setItem(${JSON.stringify(INTRO_SEEN_KEY)},"1");
d.setAttribute("data-intro","play")}catch(e){}})();`;

const BODY = `(function(){var d=document.documentElement;if(d.getAttribute("data-intro")!=="play")return;
var box,done=false,timers=[];
function finish(){if(done)return;done=true;for(var i=0;i<timers.length;i++)clearTimeout(timers[i]);
d.setAttribute("data-intro","done");setTimeout(function(){try{box&&box.remove()}catch(e){}d.removeAttribute("data-intro")},450)}
try{box=document.createElement("div");box.className="intro-splash";box.setAttribute("role","presentation");
var v=document.createElement("video");v.muted=true;v.defaultMuted=true;v.playsInline=true;v.autoplay=true;
v.setAttribute("muted","");v.setAttribute("playsinline","");v.setAttribute("aria-hidden","true");v.preload="auto";
v.src=${JSON.stringify(INTRO_SRC)};
var b=document.createElement("button");b.type="button";b.className="intro-skip";b.textContent="Skip intro";
box.appendChild(v);box.appendChild(b);document.body.appendChild(box);
v.addEventListener("ended",finish);v.addEventListener("error",finish);
box.addEventListener("click",finish);document.addEventListener("keydown",finish,{once:true});
var started=false;v.addEventListener("playing",function(){started=true});
timers.push(setTimeout(function(){if(!started)finish()},1800));
timers.push(setTimeout(finish,6500));
var pr=v.play();if(pr&&pr.catch)pr.catch(finish)}catch(e){finish()}})();`;

export const INTRO_HEAD_SCRIPT = HEAD.replace(/\n/g, "");
export const INTRO_BODY_SCRIPT = BODY.replace(/\n/g, "");
