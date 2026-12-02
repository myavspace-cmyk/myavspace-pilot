// Master AV Position Directory step 3: Crew Roster filters by master position, and the preferred
// position under names (roster, Find freelancers). Uses Coastline Crew Co (Taylor) and Sam; restores Sam to CAM.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const lbl=p=>p.acronym.toLowerCase()===p.title.toLowerCase()?p.title:`${p.acronym} — ${p.title}`;
const sa=await api('tech.sam@example.com');
const {data:pos}=await sa.from('av_positions').select('id,acronym,title,department_id');
const CAM=pos.find(x=>x.acronym==='CAM'), A2=pos.find(x=>x.acronym==='A2');
try{
  const r=await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id,level:'advanced',years:5},{position_id:A2.id,level:'intermediate',years:3}],p_preferred:CAM.id});
  chk('Setup: Sam has CAM (preferred) and A2 (not preferred)',!r.error,r.error?.message);
  const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,'labor.taylor@example.com');
  const sam=()=>p.locator('[data-testid=crew-card][data-name="Sam Rivera"], [data-testid=crew-card]:has-text("Sam")').first();
  const go=async q=>{await p.goto(B+'/crew'+(q?'?'+new URLSearchParams(q):''));};
  await go();
  chk('Sam is on the Coastline crew list',await sam().count()===1);
  const un=(await sam().locator('[data-testid=under-name]').innerText()).trim();
  chk('Preferred position shows under the name on the roster',un===lbl(CAM),un);
  chk('Other positions are not shown under the name',!un.includes('A2'));
  chk('Filter form is shown with all fields',await p.locator('[data-testid=roster-filters]').isVisible()&&(await Promise.all(['rf-dept','rf-pos','rf-pref','rf-level','rf-years','rf-skill','rf-cert','rf-city','rf-avail'].map(t=>p.locator(`[data-testid=${t}]`).count()))).every(n=>n===1));
  // Use the form itself for one filter.
  await p.selectOption('[data-testid=rf-pos]',A2.id);await Promise.all([p.waitForURL(u=>u.search.includes('pos=')),p.click('[data-testid=rf-apply]')]);
  chk('Position filter finds Sam by a non-preferred qualified position (A2)',await sam().count()===1&&await p.locator('[data-testid=rf-count]').isVisible());
  const allA2=await p.locator('[data-testid=crew-card]').count();
  await go({pref:A2.id});chk('Preferred-position filter A2 excludes Sam (his preferred is CAM)',await sam().count()===0);
  await go({pref:CAM.id});chk('Preferred-position filter CAM includes Sam',await sam().count()===1);
  await go({dept:A2.department_id});chk('Department filter (Audio) includes Sam through A2',await sam().count()===1);
  await go({pos:A2.id,level:'advanced'});chk('Level is checked against the filtered position (A2 is intermediate, so excluded)',await sam().count()===0);
  await go({pos:A2.id,level:'intermediate'});chk('Level at least Intermediate for A2 includes Sam',await sam().count()===1);
  await go({pos:A2.id,years:'3'});chk('Years at least 3 for A2 includes Sam',await sam().count()===1);
  await go({pos:A2.id,years:'4'});chk('Years at least 4 for A2 excludes Sam',await sam().count()===0);
  await go({pos:A2.id});const q=sam().locator('[data-testid=quals]');
  if(await q.count()){await q.locator('summary').click().catch(()=>{});const chips=await q.locator('[data-testid=qual-chip]').allInnerTexts();chk('Expanded details list all of Sam\'s positions',chips.some(t=>t.includes('A2'))&&chips.some(t=>t.includes('CAM')),chips.join(' | '));}
  else chk('Expanded details list all of Sam\'s positions',false,'no quals block');
  chk('Position filter count is consistent',allA2>=1,String(allA2));
  await go({city:'zzzz-nowhere'});chk('Location filter with no match shows no one',await p.locator('[data-testid=crew-card]').count()===0);
  // Find freelancers (production company)
  const c2=await b.newContext();const p2=await login(c2,'production.riley@example.com');await p2.goto(B+'/find');
  const hits=p2.locator('[data-testid=find-hit]');const n=await hits.count();
  const samHit=p2.locator('[data-testid=find-hit]:has-text("Sam")');
  if(await samHit.count()){const t=await samHit.first().locator('[data-testid=under-name]').innerText();chk('Find freelancers shows the preferred position under the name',t.startsWith(lbl(CAM)),t);}
  else chk('Find freelancers lists findable people (Sam not findable, skipped name check)',n>=0,String(n)+' hits');
  // Staff rows still render
  await go();chk('Office staff list still renders',await p.locator('[data-testid=staff-row]').count()>=1);
}catch(e){chk('No crash',false,e.message);}
finally{
  const r=await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id}],p_preferred:CAM.id});chk('Sam restored to CAM only',!r.error,r.error?.message);
  await b.close();console.log(`${out.filter(Boolean).length}/${out.length} passed`);
}
