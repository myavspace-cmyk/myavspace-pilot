// Home, Settings, Bulletin, Tasks, Classes, Jobs. Creates its own fictional posts and listings (stamped titles).
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const X=new Date().toISOString().slice(5,16).replace(/[-:T]/g,'');
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
const today=new Date(Date.now()-6*3600e3).toISOString().slice(0,10), soon=new Date(Date.now()+10*86400e3).toISOString().slice(0,10);
try{
const J=await as('tech.jordan@example.com');
const nav=await J.p.locator('nav.nav').innerText();
chk('Freelancer menu has the demo sections',['Home','Notifications','Bulletin','Tasks','Classes','Jobs','Gigs','Profile','Settings'].every(x=>nav.includes(x)),nav.replace(/\n/g,', '));
chk('Home shows Action required',await J.p.locator('[data-testid=home-actions]').count()===1);
await J.p.goto(B+'/settings');await J.p.check('[data-testid=theme-dark]');
chk('Dark theme applies at once',await J.p.getAttribute('html','data-app-theme')==='dark');
await J.p.reload();chk('Dark theme kept after reload',await J.p.getAttribute('html','data-app-theme')==='dark');
await J.p.goto(B+'/settings');await J.p.check('[data-testid=theme-system]');
chk('System theme clears the override',await J.p.getAttribute('html','data-app-theme')===null);
await J.p.reload();chk('System theme kept after reload',await J.p.getAttribute('html','data-app-theme')===null);

// Bulletin
const L=await as('labor.taylor@example.com');await L.p.goto(B+'/bulletin');await L.p.click('[data-testid=new-post]');
await L.p.selectOption('[data-testid=post-kind]','last_minute');await L.p.selectOption('[data-testid=post-audience]','crew');
await L.p.fill('[data-testid=post-title]','Need an A2 tomorrow '+X);await L.p.fill('[data-testid=post-body]','Harborview call 7 AM. Reply in Gigs.');
let u=await submit(L.p,L.p.locator('[data-testid=post-send]'));chk('Labor posts a last-minute notice',/Posted/.test(u),u.split('?')[1]);
await J.p.goto(B+'/bulletin');chk('Crew sees the crew post',await J.p.locator('[data-testid=post]',{hasText:'Need an A2 tomorrow '+X}).count()===1);
await J.p.goto(B+'/notifications');chk('Crew is notified of the last-minute post',(await J.p.locator('[data-testid=notification]').allInnerTexts()).some(t=>t.includes('Need an A2 tomorrow '+X)));
const cas=await api('outsider.casey@example.com');const cp=await cas.from('posts').select('id').ilike('title','%'+X+'%');chk('Unrelated company cannot see the crew post',(cp.data??[]).length===0);
await L.p.goto(B+'/bulletin');const lp=L.p.locator('[data-testid=post]',{hasText:'Need an A2 tomorrow '+X});
await submit(L.p,lp.locator('[data-testid=pin-post]'));chk('Admin pins a post',await L.p.locator('[data-testid=post]',{hasText:X}).first().locator('[data-testid=pinned]').count()===1);

// Tasks
await L.p.goto(B+'/tasks');await L.p.fill('[data-testid=task-title]','Bring spare IEM packs '+X);await L.p.selectOption('[data-testid=task-owner]',{label:'Jordan Reyes (crew)'});await L.p.fill('[data-testid=task-due]',today);
u=await submit(L.p,L.p.locator('[data-testid=add-task]'));chk('Labor assigns a task to crew',/Task added/.test(u),u.split('?')[1]);
await J.p.goto(B+'/tasks');const jt=J.p.locator('[data-testid=task]',{hasText:'Bring spare IEM packs '+X});chk('Freelancer sees the assigned task',await jt.count()===1);
await J.p.goto(B+'/notifications');chk('Task due shows in Action Required',(await J.p.locator('[data-testid=action-item]').allInnerTexts()).some(t=>t.includes('Bring spare IEM packs '+X)));
await J.p.goto(B+'/tasks');await submit(J.p,J.p.locator('[data-testid=task]',{hasText:X}).locator('[data-testid=toggle-task]'));
chk('Freelancer marks it done',await J.p.locator('[data-testid=task][data-done="1"]',{hasText:X}).count()===1);
const ja=await api('tech.jordan@example.com');const jbad=await ja.rpc('save_task',{p_org:(await ja.from('labor_roster').select('labor_org').limit(1)).data?.[0]?.labor_org,p_title:'x',p_owner:null,p_due:null,p_event:null});
chk('Freelancers cannot create company tasks',!!jbad.error);

// Classes
const P=await as('production.riley@example.com');await P.p.goto(B+'/classes');await P.p.click('[data-testid=new-class]');
await P.p.fill('[data-testid=class-title]','RF Coordination Basics '+X);await P.p.fill('[data-testid=class-date]',soon);await P.p.fill('[data-testid=class-time]','18:00');await P.p.fill('[data-testid=class-seats]','2');
u=await submit(P.p,P.p.locator('[data-testid=class-save]'));chk('Production lists a class',/Class listed/.test(u),u.split('?')[1]);
await J.p.goto(B+'/classes');let jc=J.p.locator('[data-testid=class]',{hasText:'RF Coordination Basics '+X});chk('Freelancer sees the class with 2 seats left',/2 of 2 left/.test(await jc.innerText()));
await submit(J.p,jc.locator('[data-testid=register]'));jc=J.p.locator('[data-testid=class]',{hasText:'RF Coordination Basics '+X});
chk('Freelancer registers',await jc.locator('[data-testid=registered]').count()===1&&/1 of 2 left/.test(await jc.innerText()));
await P.p.goto(B+'/classes');chk('Provider sees who registered',/Jordan Reyes/.test(await P.p.locator('[data-testid=class]',{hasText:X}).locator('[data-testid=class-roster]').innerText()));

// Jobs
await P.p.goto(B+'/jobs');await P.p.click('[data-testid=new-job]');await P.p.fill('[data-testid=job-title]','Staff Video Engineer '+X);
u=await submit(P.p,P.p.locator('[data-testid=job-save]'));chk('Production posts a position',/Position posted/.test(u),u.split('?')[1]);
const S=await as('tech.sam@example.com');await S.p.goto(B+'/jobs');const sj=S.p.locator('[data-testid=job]',{hasText:'Staff Video Engineer '+X});
await sj.locator('[data-testid=job-note]').fill('Five seasons of corporate IMAG');u=await submit(S.p,sj.locator('[data-testid=apply-job]'));chk('Freelancer applies to a job',/Application sent/.test(u));
await P.p.goto(B+'/jobs');const pa=P.p.locator('[data-testid=job]',{hasText:X}).locator('[data-testid=job-applicant][data-name="Sam Ortiz"]');
chk('Company sees the applicant and note',/corporate IMAG/.test(await pa.innerText()));
await submit(P.p,pa.locator('[data-testid=applicant-hired]'));
await S.p.goto(B+'/jobs');chk('Applicant sees Hired',/hired/i.test(await S.p.locator('[data-testid=job]',{hasText:X}).locator('[data-testid=job-status]').innerText()));
const sa=await api('tech.sam@example.com');const peek=await sa.rpc('job_applicants',{p_job:(await sa.from('jobs').select('id').ilike('title','%'+X+'%').single()).data.id});
chk('Applicants cannot read the applicant list',(peek.data??[]).length===0);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} section checks`);process.exit(out.every(Boolean)?0:1);
