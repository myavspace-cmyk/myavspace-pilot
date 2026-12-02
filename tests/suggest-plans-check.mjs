// Suggest a Change (app-wide only) and Plans & Billing (sandbox). Stamped titles; leaves one "QA idea" under review per run unless ADMIN_EMAIL is set.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const X=new Date().toISOString().slice(5,16).replace(/[-:T]/g,'');
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
async function post(p,title){await p.goto(B+'/suggest');await p.click('[data-testid=new-suggestion] summary');await p.fill('[data-testid=sg-title]',title);await p.fill('[data-testid=sg-body]','QA check '+X);return submit(p,p.locator('[data-testid=sg-send]'));}
const card=(p,t)=>p.locator(`[data-testid=suggestion][data-title="${t}"]`);
try{
const J=await as('tech.jordan@example.com'), S=await as('tech.sam@example.com'), L=await as('labor.taylor@example.com');
chk('Menu has Suggest a Change and Plans & Billing',/Suggest a Change[\s\S]*Profile[\s\S]*Plans & Billing[\s\S]*Settings/.test(await J.p.locator('nav.nav').innerText()));
await J.p.goto(B+'/suggest');chk('Starter app-wide idea is listed',await card(J.p,'Show travel time between back-to-back calls').count()===1);

// App-wide only: no workspace option, any account type can post and vote, only MyAVSpace admins change status.
const C=await as('outsider.casey@example.com');
await L.p.goto(B+'/suggest');await L.p.click('[data-testid=new-suggestion] summary');
chk('No "My Workspace" option; new ideas route to MyAVSpace',await L.p.locator('[data-testid=sg-scope]').count()===0&&/go to MyAVSpace/.test(await L.p.locator('[data-testid=sg-route]').innerText()));
const A='QA idea app '+X;let u=await post(L.p,A);chk('Company admin (Taylor, Labor Provider) posts an idea',/posted to MyAVSpace/.test(u),u.split('?')[1]);
const la=await api('labor.taylor@example.com');const row=(await la.from('suggestions').select('id,scope,org_id,status').eq('title',A)).data?.[0];
chk('It is stored app-wide, not under the company',row?.scope==='app'&&row?.org_id===null,JSON.stringify(row));const sid=row?.id;
chk('Author vote counts',/1 of 2/.test(await card(L.p,A).locator('[data-testid=sg-votes]').innerText()));
await J.p.goto(B+'/suggest');chk('Users in other account types see it (freelancer Jordan)',await card(J.p,A).count()===1);
await C.p.goto(B+'/suggest');await submit(C.p,card(C.p,A).locator('[data-testid=sg-vote]'));chk('Another company admin (Casey, Event Planner) votes, reaching review',await card(C.p,A).getAttribute('data-status')==='review');
const ca=await api('outsider.casey@example.com');
const ws=await ca.rpc('save_suggestion',{p_scope:'workspace',p_title:'QA idea forced '+X,p_body:'QA',p_area:'Other'});
const wr=(await ca.from('suggestions').select('scope,org_id').eq('id',ws.data)).data?.[0];chk('Backend routes a "workspace" request to MyAVSpace anyway',!ws.error&&wr?.scope==='app'&&wr?.org_id===null,JSON.stringify(wr));
await ca.rpc('remove_suggestion',{p_id:ws.data});
for(const [who,cl] of [['Taylor (company admin)',la],['Casey (company admin)',ca]]){
  const d=await cl.rpc('decide_suggestion',{p_id:sid,p_status:'approved',p_note:null});chk(`${who} cannot approve in the backend`,!!d.error&&/MyAVSpace admins/.test(d.error.message),d.error?.message);
  const t=await cl.rpc('set_suggestion_threshold',{p_id:sid,p_threshold:1});chk(`${who} cannot change the vote threshold`,!!t.error,t.error?.message);
  await cl.from('suggestions').update({status:'implemented'}).eq('id',sid);
}
const st=(await la.from('suggestions').select('status').eq('id',sid)).data?.[0]?.status;chk('Direct table writes cannot change status',st==='review',st);
const ck=await la.rpc('suggestion_check',{p_id:sid});chk('Internal review trigger is not callable',!!ck.error,ck.error?.message);
await L.p.goto(B+'/suggest');chk('No approve, decline or implemented buttons for non-admins',await L.p.locator('[data-testid=sg-approve],[data-testid=sg-decline],[data-testid=sg-implemented]').count()===0&&await L.p.locator('[data-testid=sgtab-review]').count()===0);

// Older company-only idea stays private to Coastline and has no reviewer outside MyAVSpace.
const W='Flag certifications that expire within 30 days';
await L.p.goto(B+'/suggest?tab=workspace');chk('Coastline still sees its older private idea under its own tab',await card(L.p,W).count()===1&&/only \(older\)/.test(await L.p.locator('[data-testid=sgtab-workspace]').innerText()));
await J.p.goto(B+'/suggest');await C.p.goto(B+'/suggest');chk('Other accounts cannot see it',await card(J.p,W).count()===0&&await card(C.p,W).count()===0);
const wid=(await la.from('suggestions').select('id').eq('title',W)).data?.[0]?.id;const wd=await la.rpc('decide_suggestion',{p_id:wid,p_status:'approved',p_note:null});chk('Its company admin can no longer change its status',!!wd.error,wd.error?.message);

// MyAVSpace admin (only when ADMIN_EMAIL is given; the pilot needs a row in pilot_admins).
if(process.env.ADMIN_EMAIL){const M=await as(process.env.ADMIN_EMAIL);await M.p.goto(B+'/suggest?tab=review');
  await M.p.fill(`[data-testid=suggestion][data-title="${A}"] [data-testid=sg-decide-note]`,'QA approve');await submit(M.p,card(M.p,A).locator('[data-testid=sg-approve]'));chk('MyAVSpace admin approves',await card(M.p,A).getAttribute('data-status')==='approved');
  await submit(M.p,card(M.p,A).locator('[data-testid=sg-implemented]'));await M.p.goto(B+'/suggest?tab=app');chk('MyAVSpace admin marks it implemented',await card(M.p,A).getAttribute('data-status')==='implemented');
  const ma=await api(process.env.ADMIN_EMAIL);chk('MyAVSpace admin cannot see company-only ideas',(await ma.from('suggestions').select('id').eq('title',W)).data?.length===0);
  await submit(M.p,card(M.p,A).locator('[data-testid=sg-remove]'));chk('MyAVSpace admin removes the QA idea',await card(M.p,A).count()===0);
}else console.log('SKIP MyAVSpace admin steps: set ADMIN_EMAIL to an account in pilot_admins');

// Plans & Billing sandbox.
await J.p.goto(B+'/plans');chk('Sandbox banner shows',await J.p.locator('[data-testid=billing-sandbox]').count()===1);
chk('Freelancer sees freelancer plans only',(await J.p.locator('[data-testid=plan-card]').evaluateAll(e=>e.map(x=>x.dataset.plan))).every(c=>c.startsWith('free_')));
if(await J.p.locator('[data-testid=plan-card][data-plan=free_pro] [data-testid=choose-plan]').count()===0){await submit(J.p,J.p.locator('[data-testid=plan-card][data-plan=free_basic] [data-testid=choose-plan]'));await J.p.goto(B+'/plans');}
await submit(J.p,J.p.locator('[data-testid=plan-card][data-plan=free_pro] [data-testid=choose-plan]'));
chk('Freelancer switches to Pro',(await J.p.locator('[data-testid=plan-name]').innerText())==='Pro');
chk('A sandbox charge line is recorded',(await J.p.locator('[data-testid=charge]').allInnerTexts()).some(t=>/Pro plan, first month \(sandbox\)/.test(t)));
await J.p.goto(B+'/plans');await submit(J.p,J.p.locator('[data-testid=plan-card][data-plan=free_basic] [data-testid=choose-plan]'));chk('Freelancer switches back to Basic',(await J.p.locator('[data-testid=plan-name]').innerText())==='Basic');
await L.p.goto(B+'/plans');if(await L.p.locator('[data-testid=plan-card][data-plan=lab_flat] [data-testid=choose-plan]').count()===0){await submit(L.p,L.p.locator('[data-testid=cancel-plan]'));await L.p.goto(B+'/plans');}
chk('Labor sees labor plans',(await L.p.locator('[data-testid=plan-card]').evaluateAll(e=>e.map(x=>x.dataset.plan))).every(c=>c.startsWith('lab_')));
await submit(L.p,L.p.locator('[data-testid=plan-card][data-plan=lab_flat] [data-testid=choose-plan]'));chk('Labor admin picks Flat monthly',(await L.p.locator('[data-testid=plan-name]').innerText())==='Flat monthly');
const cc=await ca.from('sandbox_charges').select('id');const cp=await ca.from('sandbox_plans').select('payer');
const casey=(await ca.auth.getUser()).data.user.id;chk('Other companies cannot see these charges or plans',(cc.data??[]).length===0&&(cp.data??[]).every(r=>r.payer===casey),`${(cc.data??[]).length} charges, ${(cp.data??[]).length} plans`);
const bad=await ca.rpc('choose_sandbox_plan',{p_plan:'lab_flat'});chk('Plans are limited to your account type',!!bad.error,bad.error?.message);
await L.p.goto(B+'/plans');await submit(L.p,L.p.locator('[data-testid=cancel-plan]'));chk('Labor admin cancels',/Pilot access/.test(await L.p.locator('[data-testid=plan-name]').innerText()));
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} suggest and plan checks`);await b.close();process.exit(out.every(Boolean)?0:1);
