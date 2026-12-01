// Suggest a Change and Plans & Billing (sandbox). Stamped titles; leaves one "QA idea" app-wide suggestion under review per run.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const X=new Date().toISOString().slice(5,16).replace(/[-:T]/g,'');
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
async function post(p,title,scope){await p.goto(B+'/suggest');await p.click('[data-testid=new-suggestion] summary');await p.fill('[data-testid=sg-title]',title);await p.fill('[data-testid=sg-body]','QA check '+X);await p.selectOption('[data-testid=sg-scope]',scope);return submit(p,p.locator('[data-testid=sg-send]'));}
const card=(p,t)=>p.locator(`[data-testid=suggestion][data-title="${t}"]`);
try{
const J=await as('tech.jordan@example.com'), S=await as('tech.sam@example.com'), L=await as('labor.taylor@example.com');
chk('Menu has Suggest a Change and Plans & Billing',/Suggest a Change[\s\S]*Profile[\s\S]*Plans & Billing[\s\S]*Settings/.test(await J.p.locator('nav.nav').innerText()));
await J.p.goto(B+'/suggest');chk('Starter app-wide idea is listed',await card(J.p,'Show travel time between back-to-back calls').count()===1);

// App-wide: votes, withdraw, threshold moves it to Under Review.
const A='QA idea app '+X;let u=await post(J.p,A,'app');chk('Freelancer posts an app-wide idea',/posted to MyAVSpace/.test(u),u.split('?')[1]);
chk('Author vote counts',/1 of 2/.test(await card(J.p,A).locator('[data-testid=sg-votes]').innerText()));
await S.p.goto(B+'/suggest');await submit(S.p,card(S.p,A).locator('[data-testid=sg-vote]'));chk('Another user votes, reaching the threshold',await card(S.p,A).getAttribute('data-status')==='review');
const sa=await api('tech.sam@example.com');const sid=(await sa.from('suggestions').select('id').eq('title',A)).data?.[0]?.id;
const late=await sa.rpc('vote_suggestion',{p_id:sid,p_on:false});chk('Voting closes once under review',!!late.error,late.error?.message);
const la=await api('labor.taylor@example.com');const ld=await la.rpc('decide_suggestion',{p_id:sid,p_status:'approved',p_note:null});chk('Only MyAVSpace admins decide app-wide ideas',!!ld.error);

// Workspace: private to Coastline, admin approves and marks implemented.
const W='QA idea workspace '+X;u=await post(L.p,W,'workspace');chk('Labor admin posts a workspace idea',/shared with your workspace/.test(u),u.split('?')[1]);
await J.p.goto(B+'/suggest');chk('Non-members cannot see workspace ideas',await card(J.p,W).count()===0);
await L.p.goto(B+'/suggest');await L.p.fill(`[data-testid=suggestion][data-title="${W}"] [data-testid=sg-decide-note]`,'Shipping next sprint');
await submit(L.p,card(L.p,W).locator('[data-testid=sg-approve]'));chk('Workspace admin approves',await card(L.p,W).getAttribute('data-status')==='approved');
await submit(L.p,card(L.p,W).locator('[data-testid=sg-implemented]'));chk('Admin marks it implemented',await card(L.p,W).getAttribute('data-status')==='implemented');
await submit(L.p,card(L.p,W).locator('[data-testid=sg-remove]'));chk('Admin removes it',await card(L.p,W).count()===0);

// Freelancer private list.
const P='QA idea private '+X;await post(J.p,P,'workspace');chk('Freelancer private idea goes straight to review',await card(J.p,P).getAttribute('data-status')==='review');
await S.p.goto(B+'/suggest');chk('Other freelancers cannot see it',await card(S.p,P).count()===0);
await J.p.goto(B+'/suggest');await submit(J.p,card(J.p,P).locator('[data-testid=sg-remove]'));chk('Owner removes their private idea',await card(J.p,P).count()===0);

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
const ca=await api('outsider.casey@example.com');const cc=await ca.from('sandbox_charges').select('id');const cp=await ca.from('sandbox_plans').select('payer');
const casey=(await ca.auth.getUser()).data.user.id;chk('Other companies cannot see these charges or plans',(cc.data??[]).length===0&&(cp.data??[]).every(r=>r.payer===casey),`${(cc.data??[]).length} charges, ${(cp.data??[]).length} plans`);
const bad=await ca.rpc('choose_sandbox_plan',{p_plan:'lab_flat'});chk('Plans are limited to your account type',!!bad.error,bad.error?.message);
await L.p.goto(B+'/plans');await submit(L.p,L.p.locator('[data-testid=cancel-plan]'));chk('Labor admin cancels',/Pilot access/.test(await L.p.locator('[data-testid=plan-name]').innerText()));
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} suggest and plan checks`);await b.close();process.exit(out.every(Boolean)?0:1);
