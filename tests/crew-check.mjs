// Crew roster, profile and privacy checks against a deployed URL.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL, PW=process.env.PILOT_PW, SHOW=process.env.SHOW || 'Northwind Partner Summit';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email,w=1280){const c=await b.newContext({viewport:{width:w,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:process.env.SHOW||'Northwind Partner Summit'}).click();await p.waitForSelector('[data-testid=event-name]');};

let {p,c}=await as('labor.taylor@example.com');
await p.goto(B+'/crew');
chk('Labor Crew Roster lists the fictional freelancers',(await p.locator('[data-testid=crew-card]',{hasText:'Jordan Reyes'}).count())===1&&(await p.locator('[data-testid=crew-card]',{hasText:'Sam Ortiz'}).count())===1);
chk('Labor sees default rates',(await p.locator('[data-testid=crew-card]',{hasText:'Jordan Reyes'}).locator('[data-testid=crew-rate]').innerText()).includes('$'));
await p.locator('[data-testid=crew-card]',{hasText:'Sam Ortiz'}).locator('summary',{hasText:'Edit rate'}).click();
const card=p.locator('[data-testid=crew-card]',{hasText:'Sam Ortiz'});
await card.locator('input[name=notes]').fill('Prefers early calls (QA note)');await card.locator('button',{hasText:'Save'}).click();
await p.waitForSelector('text=Crew terms saved');chk('Labor admin saves a private note',(await p.innerText('main')).includes('Prefers early calls'));
await p.goto(B+'/crew?q=steadicam');chk('Crew search by skill',(await p.locator('[data-testid=crew-card]').count())===1);
await openShow(p);chk('Labor sees crew phone on show roster',(await p.locator('[data-testid=roster-phone]').first().innerText()).includes('555'));await c.close();

({p,c}=await as('planner.avery@example.com'));await openShow(p);
const pt=await p.innerText('main');chk('Planner roster has no phone column',(await p.locator('[data-testid=roster-phone]').count())===0&&!pt.includes('555-0141'));
await p.goto(B+'/crew');chk('Planner Staff Roster shows no crew rates',!(await p.innerText('main')).includes('$'));await c.close();

({p,c}=await as('tech.jordan@example.com'));await p.goto(B+'/profile');
await p.fill('input[name=city]','Oak Park, IL');await p.click('text=Save profile');await p.waitForSelector('text=Profile saved');
chk('Freelancer edits own profile',(await p.inputValue('input[name=city]'))==='Oak Park, IL');await p.fill('input[name=city]','Chicago, IL');await p.click('text=Save profile');await p.waitForSelector('text=Profile saved');await c.close();

const jordan=await api('tech.jordan@example.com');
const own=await jordan.from('labor_roster').select('notes');chk('Freelancer cannot read private crew notes',!!own.error||(own.data??[]).every(r=>r.notes===undefined),own.error?'refused':'');
const lc=await jordan.rpc('labor_crew',{p_labor_org:(await jordan.from('labor_roster').select('labor_org')).data?.[0]?.labor_org});chk('Freelancer cannot call labor_crew',!!lc.error);
const direct=await jordan.from('profiles').update({full_name:'Hacked'}).eq('email','tech.jordan@example.com').select();chk('Direct profile edits are blocked',(direct.data??[]).length===0);
const planner=await api('planner.avery@example.com');
const pp=await planner.from('profiles').select('phone').eq('email','tech.jordan@example.com');chk('Planner cannot read freelancer phone via API',(pp.data??[]).length===0);
const prod=await api('production.riley@example.com');
const prp=await prod.from('profiles').select('phone').eq('email','tech.jordan@example.com');chk('Production on the show can read booked crew phone',(prp.data??[])[0]?.phone?.includes('555'));
const outs=await api('outsider.casey@example.com');const op=await outs.from('profiles').select('id').eq('email','tech.jordan@example.com');chk('Unrelated account cannot read freelancer profile',(op.data??[]).length===0);
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} crew checks`);process.exit(out.every(Boolean)?0:1);
