// Schedule views check against a deployed URL (BASE_URL, PILOT_PW from the environment).
import { chromium } from 'playwright';
const B=process.env.BASE_URL, PW=process.env.PILOT_PW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
async function as(email,w=1280){const c=await b.newContext({viewport:{width:w,height:900}});const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c,errs};}
const chk=(n,ok,d='')=>{out.push(ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
let {p,c}=await as('planner.avery@example.com');
await p.goto(B+'/schedule');chk('Planner Show Schedule month shows shows',(await p.locator('.pc-nm').count())>0);
await p.goto(B+'/schedule?v=year&d=2027-01-01');chk('Year view renders 12 months',(await p.locator('.ym').count())===12);
await p.goto(B+'/schedule?v=week&d=2027-01-14');chk('Week view lists Northwind',(await p.innerText('main')).includes('Northwind'));
chk('Planner sees no pay on schedule',!(await p.innerText('main')).includes('$'));await c.close();
({p,c}=await as('labor.taylor@example.com'));await p.goto(B+'/schedule?v=agenda');const t=await p.innerText('main');chk('Labor Crew Schedule lists Jordan Reyes',t.includes('Jordan Reyes'));chk('Labor crew schedule hides pay',!t.includes('$'));await c.close();
({p,c}=await as('tech.jordan@example.com',390));await p.goto(B+'/schedule?v=week&d=2027-01-14');chk('Freelancer week summary shows est. pay',/\$/.test(await p.innerText('.wsum')));chk('Freelancer mobile no overflow',!(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth)));
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} schedule checks`);process.exit(out.every(Boolean)?0:1);
