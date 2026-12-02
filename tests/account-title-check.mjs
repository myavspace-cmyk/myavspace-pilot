// Top-bar account area: avatar, then name with job title (or workspace role) underneath, then Sign out. Phone drawer shows the same title.
import { chromium, devices } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
const cases=[['labor.taylor','Taylor Brooks','Crew Coordinator'],['tech.jordan','Jordan Reyes','A1 — Lead Audio Engineer'],['production.riley','Riley Chen','Production Manager'],['planner.avery','Avery Holt','Event Planner'],['outsider.casey','Casey Lin','Event Planner (role fallback)']];
try{
for(const [u,name,title] of cases){
  const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,u+'@example.com');await p.goto(B+'/');
  const v=await p.evaluate(()=>{const who=document.querySelector('header.top .who');const nm=who.querySelector('[data-testid=who-name]');const R=e=>e.getBoundingClientRect();
    const av=who.querySelector('.av'),so=who.querySelector('.so'),b=nm.querySelector('b'),t=nm.querySelector('[data-testid=who-title]');
    return {name:b.textContent,title:t.textContent,avLeft:R(av).right<=R(nm).left,soRight:R(so).left>=R(nm).right,below:R(t).top>=R(b).bottom-1,smaller:parseFloat(getComputedStyle(t).fontSize)<parseFloat(getComputedStyle(b).fontSize),muted:getComputedStyle(t).color!==getComputedStyle(b).color};});
  const want=title.replace(' (role fallback)','');
  chk(`${name}: name and title "${title}"`,v.name===name&&v.title===want,`${v.name} / ${v.title}`);
  chk(`${name}: avatar left, title below the name, Sign out right, smaller muted title`,v.avLeft&&v.soRight&&v.below&&v.smaller&&v.muted,JSON.stringify(v));
  await c.close();
}
const pc=await b.newContext({...devices['iPhone 13']});const pp=await login(pc,'labor.taylor@example.com');await pp.click('[data-testid=hamb]');await pp.waitForTimeout(350);
const dt=await pp.locator('[data-testid=drawer] .dr-user span:not(.av)').innerText();chk('Phone drawer shows the job title next to Sign out',dt.trim()==='Crew Coordinator',dt);
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} account title checks`);await b.close();process.exit(out.every(Boolean)?0:1);
