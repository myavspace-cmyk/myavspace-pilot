// Warehouse Phase 2d/2e: Shortages tab on the Warehouse page and prep tracking on a show's gear list.
// Uses Brightline (production.riley, admin) on a QA show. Creates a "QA Prep <stamp>" section and removes it at the end.
import { chromium } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW||'QA Check Show 17';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url().replace(/\+/g,' '));};
const TAG='QA Prep '+Date.now().toString().slice(-6);const ITEM='Yamaha CL5 digital console';
const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,'production.riley@example.com');
let gearUrl='';const sec=()=>p.locator('[data-testid=gear-section]',{hasText:TAG});
try{
  await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).first().click();await p.waitForSelector('[data-testid=event-name]');
  gearUrl=p.url().split('?')[0].replace(/\/$/,'')+'/gear';await p.goto(gearUrl);
  await p.fill('[data-testid=section-label]',TAG);let u=await submit(p,p.locator('[data-testid=add-section-btn]'));chk('Add a QA gear section',/Section added/.test(u),u.split('?')[1]);
  await sec().locator('[data-testid=add-item]').selectOption({label:new RegExp('^'+ITEM)});await sec().locator('[data-testid=add-qty]').fill('3');
  u=await submit(p,sec().locator('[data-testid=add-line-btn]'));chk('Add 3 of an item the company owns 1 of',/Item added|Quantity added/.test(u));
  const line=()=>sec().locator('[data-testid=gear-line]',{hasText:ITEM});
  chk('The line shows as short',(await line().locator('[data-testid=line-short]').innerText()).includes('short'));
  // 2d Shortages tab
  await p.goto(B+'/warehouse?tab=short');const ss=p.locator('[data-testid=short-show]',{hasText:SHOW});
  chk('Warehouse Shortages tab lists the show',await ss.count()===1&&(await p.locator('[data-testid=wtab-short]').innerText()).startsWith('Shortages ('));
  chk('Shortage row names the item and how many are short',(await ss.locator('[data-testid=short-item]',{hasText:ITEM}).innerText()).match(/\b[23]\b/)!=null);
  await Promise.all([p.waitForURL(/\/gear/),ss.locator('[data-testid=short-open]').click()]);chk('"Open gear list" goes to that show\'s gear list',p.url().includes('/gear'));
  // 2e prep tracking
  chk('Prep summary shows planned items',/planned/.test(await p.locator('[data-testid=prep-progress]').innerText()));
  await line().locator('[data-testid=status-select]').selectOption('pulled');u=await submit(p,line().locator('[data-testid=status-save]'));
  chk('Mark one item pulled',/Marked as pulled/.test(u)&&(await line().locator('[data-testid=line-status]').innerText())==='Pulled');
  chk('Quantity is locked once pulled',await line().locator('[data-testid=line-qty]').count()===0);
  u=await submit(p,sec().locator('[data-testid=bulk-loaded]'));chk('Mark everything in the section loaded',/marked as loaded/.test(u)&&(await line().locator('[data-testid=line-status]').innerText())==='Loaded',u.split('msg=')[1]);
  await line().locator('[data-testid=status-select]').selectOption('damaged');u=await submit(p,line().locator('[data-testid=status-save]'));
  chk('Damaged needs a note',/Say what was damaged/.test(u));
  await line().locator('[data-testid=status-select]').selectOption('damaged');await line().locator('[data-testid=status-note]').fill('QA: cracked fader');u=await submit(p,line().locator('[data-testid=status-save]'));
  chk('Damaged with a note saves and shows the note',/damaged/.test(u)&&(await line().innerText()).includes('QA: cracked fader'));
  u=await submit(p,sec().locator('[data-testid=bulk-returned]'));chk('Bulk "returned" leaves damaged items alone',(await line().locator('[data-testid=line-status]').innerText())==='Damaged');
  chk('Prep summary counts damaged',/1 damaged/.test(await p.locator('[data-testid=prep-progress]').innerText()));
  // Access: planner can't open it; labor coordinator can't change status
  const pc=await b.newContext();const pl=await login(pc,'planner.avery@example.com');const r=await pl.goto(gearUrl);
  chk('Planners cannot open the gear list',r.status()===404||await pl.locator('[data-testid=gear-section]').count()===0);
  // Phone layout
  const mc=await b.newContext({viewport:{width:390,height:844},colorScheme:'dark'});const mp=await login(mc,'production.riley@example.com');await mp.goto(gearUrl);
  chk('Gear list with prep controls fits a phone in dark mode',await mp.evaluate(()=>document.documentElement.scrollWidth<=392));
  await mp.goto(B+'/warehouse?tab=short');chk('Shortages tab fits a phone',await mp.evaluate(()=>document.documentElement.scrollWidth<=392));
}catch(e){chk('No crash',false,e.message.slice(0,300));}
finally{
  try{ // put lines back to planned, then delete the QA section
    await p.goto(gearUrl);const ls=sec().locator('[data-testid=gear-line]');
    for(let i=0;i<await ls.count();i++){const l=ls.nth(i);await l.locator('[data-testid=status-select]').selectOption('planned');await submit(p,l.locator('[data-testid=status-save]'));}
    await sec().locator('[data-testid=delete-section-open]').click();await sec().locator('[data-testid=delete-section-confirm]').check();
    const u=await submit(p,sec().locator('[data-testid=delete-section-btn]'));chk('Cleanup: QA section removed',/Section deleted/.test(u));
  }catch(e){chk('Cleanup: QA section removed',false,e.message.slice(0,200));}
  await b.close();console.log(`${out.filter(Boolean).length}/${out.length} warehouse prep checks`);
}
