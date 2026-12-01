// Gigs and Find freelancers. Needs a fresh SHOW (sent quote, one A1 position on DATE) and a fictional LABOR company
// that labor.taylor runs, with tech.jordan and tech.sam on its crew list.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW, DATE=process.env.DATE, LABOR=process.env.LABOR||'Coastline Crew Co';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url().split('?')[0];};
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
let sam;
try{
const PL=await as('planner.avery@example.com');const show=await openShow(PL.p);await submit(PL.p,PL.p.locator('[data-testid=approve-quote]'));
const P=await as('production.riley@example.com');await P.p.goto(show);
const prow=P.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
await prow.locator('[data-testid=labor-select]').selectOption({label:LABOR});await submit(P.p,prow.locator('[data-testid=route-staffing]'));

const L=await as('labor.taylor@example.com');await L.p.goto(show);
let lrow=L.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
await lrow.locator('[data-testid=post-gig-toggle]').click();await lrow.locator('[data-testid=gig-rate]').fill('61.25');await lrow.locator('[data-testid=gig-notes]').fill('Bring your own in-ears');
let u=await submit(L.p,lrow.locator('[data-testid=post-gig]'));chk('Labor posts a routed position as a gig',/Gig posted/.test(u),u.split('?')[1]);
chk('Show page marks the position as a posted gig',await L.p.locator('[data-testid=gig-posted]').count()===1);
await P.p.goto(show);chk('Production never sees the gig rate',!(await P.p.locator('main').innerText()).includes('61.25'));
await PL.p.goto(show);chk('Planner never sees the gig rate',!(await PL.p.locator('main').innerText()).includes('61.25'));

const J=await as('tech.jordan@example.com');await J.p.goto(B+'/gigs');
let card=J.p.locator('[data-testid=open-gig]',{hasText:SHOW});
chk('Freelancer sees the open gig with its rate and notes',await card.count()===1&&/61\.25/.test(await card.innerText())&&/in-ears/.test(await card.innerText()));
await card.locator('[data-testid=apply-note]').fill('Mixed this hall last spring');u=await submit(J.p,card.locator('[data-testid=apply-gig]'));
chk('Freelancer applies',/Application sent/.test(u));
chk('Application shows under My applications',/applied/i.test(await J.p.locator('[data-testid=my-application]',{hasText:SHOW}).innerText()));
const S=await as('tech.sam@example.com');await S.p.goto(B+'/gigs');card=S.p.locator('[data-testid=open-gig]',{hasText:SHOW});
await submit(S.p,card.locator('[data-testid=apply-gig]'));
u=await submit(S.p,S.p.locator('[data-testid=my-application]',{hasText:SHOW}).locator('[data-testid=withdraw-gig]'));chk('Freelancer can withdraw',/withdrawn/.test(u));
card=S.p.locator('[data-testid=open-gig]',{hasText:SHOW});chk('Withdrawn gig is open to apply again',await card.count()===1);
await submit(S.p,card.locator('[data-testid=apply-gig]'));

const pa=await api('planner.avery@example.com'),pr=await api('production.riley@example.com'),ja=await api('tech.jordan@example.com');
const eid=show.split('/events/')[1];
const pg=await pa.rpc('open_gigs');chk('Planner gets no gigs for their own show',!(pg.data??[]).some(g=>g.event_name===SHOW));
const prg=await pr.from('gigs').select('rate').eq('event_id',eid);chk('Production cannot read gig rates through the API',(prg.data??[]).length===0);
const jg=await ja.from('gigs').select('rate');chk('Freelancers cannot read the gigs table directly',(jg.data??[]).length===0);
const sel=await ja.rpc('select_applicant',{p_gig:(await ja.rpc('open_gigs')).data.find(g=>g.event_name===SHOW).gig_id,p_user:(await ja.auth.getUser()).data.user.id});
chk('A freelancer cannot select themselves',!!sel.error);

await L.p.goto(B+'/notifications');
chk('Labor is told about applicants',(await L.p.locator('[data-testid=notification]',{hasText:SHOW}).allInnerTexts()).some(t=>/applied for A1/.test(t)));
chk('Labor Action Required: review gig applicants',(await L.p.locator('[data-testid=action-item]',{hasText:SHOW}).allInnerTexts()).some(t=>/Review gig applicants/.test(t)));
await L.p.goto(B+'/gigs');const lg=L.p.locator('[data-testid=labor-gig]',{hasText:SHOW});
chk('Labor sees both applicants with the note',await lg.locator('[data-testid=applicant]').count()===2&&/Mixed this hall/.test(await lg.innerText()));
u=await submit(L.p,lg.locator('[data-testid=applicant][data-name="Jordan Reyes"]').locator('[data-testid=select-applicant]'));
chk('Labor selects an applicant and sends the offer',/booking offer/.test(u),u.split('?')[1]);
await L.p.goto(show);lrow=L.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
chk('Offer goes out at the gig rate',/61\.25/.test(await lrow.locator('[data-testid=offer-row]',{hasText:'Jordan Reyes'}).innerText()));

await J.p.goto(B+'/gigs');chk('Freelancer sees Selected',/selected/i.test(await J.p.locator('[data-testid=my-application]',{hasText:SHOW}).innerText()));
await J.p.goto(B+'/schedule?v=agenda&d='+DATE);await J.p.locator('[data-testid=calendar-item]',{hasText:SHOW}).locator('[data-testid=confirm-offer]').click();await J.p.waitForSelector('text=Booking confirmed');
await L.p.goto(B+'/gigs');chk('Gig closes as filled once the tech confirms',/filled/i.test(await L.p.locator('[data-testid=labor-gig]',{hasText:SHOW}).locator('[data-testid=labor-gig-status]').innerText()));
await S.p.goto(B+'/gigs');chk('Other applicant is marked not selected',/not selected/i.test(await S.p.locator('[data-testid=my-application]',{hasText:SHOW}).innerText()));
await S.p.goto(B+'/notifications');chk('Other applicant is told the gig was filled',(await S.p.locator('[data-testid=notification]',{hasText:SHOW}).allInnerTexts()).some(t=>/gig was filled/.test(t)));
await J.p.goto(B+'/gigs');chk('Filled gig no longer listed as open',await J.p.locator('[data-testid=open-gig]',{hasText:SHOW}).count()===0);

// Find freelancers
sam=await api('tech.sam@example.com');await sam.rpc('set_discoverable',{p_on:false});
await L.p.goto(B+'/find?q=Sam');chk('Hidden freelancers do not show in search',await L.p.locator('[data-testid=find-hit][data-name="Sam Patel"], [data-testid=find-hit]',{hasText:'Sam'}).count()===0);
await S.p.goto(B+'/profile');await S.p.check('[data-testid=discoverable]');u=await submit(S.p,S.p.locator('[data-testid=save-profile]'));chk('Freelancer opts in to being found',/Profile saved/.test(u));
await L.p.goto(B+'/find?q=Sam');const hit=L.p.locator('[data-testid=find-hit]',{hasText:'Sam'});
chk('Labor finds the freelancer once they opt in',await hit.count()===1);
chk('Search shows no phone or email',!/@|\(\d{3}\)|555-/.test(await hit.innerText()));
chk('Crew-list members are marked',await hit.locator('[data-testid=on-roster]').count()===1);
await P.p.goto(B+'/find?q=Sam');chk('Production can search too',await P.p.locator('[data-testid=find-hit]',{hasText:'Sam'}).count()===1);
await PL.p.goto(B+'/find');chk('Planners cannot search freelancers',/production and labor companies/.test(await PL.p.locator('main').innerText()));
const jf=await ja.rpc('find_freelancers',{p_q:''});chk('Freelancers cannot search other freelancers',!!jf.error);
const cas=await api('outsider.casey@example.com');const cg=await cas.from('gig_applications').select('user_id');chk('Unrelated account sees no applications',(cg.data??[]).length===0);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
if(sam)await sam.rpc('set_discoverable',{p_on:false});
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} gig checks`);process.exit(out.every(Boolean)?0:1);
