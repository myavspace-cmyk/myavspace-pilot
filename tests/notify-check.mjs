// Notifications and Action Required across accounts. Needs a fresh SHOW with a sent quote.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url().split('?')[0];};
const inbox=async p=>{await p.goto(B+'/notifications');return {acts:await p.locator('[data-testid=action-item]',{hasText:SHOW}).allInnerTexts(),notes:await p.locator('[data-testid=notification]',{hasText:SHOW}).allInnerTexts()};};
try{
const PL=await as('planner.avery@example.com');let i=await inbox(PL.p);
chk('Planner Action Required shows the quote to review',i.acts.some(t=>/Review quote/.test(t)),i.acts.join(' / '));
chk('Planner got a "quote ready" notification',i.notes.some(t=>/Quote ready for review/.test(t)));
chk('Bell shows a count',Number((await PL.p.locator('[data-testid=bell-count]').innerText().catch(()=>'0')).replace('+',''))>0);
const show=await openShow(PL.p);await PL.p.click('[data-testid=approve-quote]');await PL.p.waitForURL(/msg=/);
i=await inbox(PL.p);chk('Approved quote leaves Action Required',!i.acts.some(t=>/Review quote/.test(t)));

const P=await as('production.riley@example.com');i=await inbox(P.p);
chk('Production is told the quote was approved',i.notes.some(t=>/Quote approved/.test(t)));
chk('Production Action Required: route staffing',i.acts.some(t=>/Route staffing/.test(t)));
await P.p.goto(show);const row=P.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
await row.locator('[data-testid=labor-select]').selectOption({label:process.env.LABOR||'Coastline Crew Co'});await row.locator('[data-testid=route-staffing]').click();await P.p.waitForURL(/msg=/);

const L=await as('labor.taylor@example.com');i=await inbox(L.p);
chk('Labor is told about the new staffing request',i.notes.some(t=>/New staffing request/.test(t)));
chk('Labor Action Required: send an offer',i.acts.some(t=>/Send an offer/.test(t)));
await L.p.goto(show);const lrow=L.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
await lrow.locator('[data-testid=freelancer-select]').selectOption({label:'Jordan Reyes'});await lrow.locator('[data-testid=pay-input]').fill('57.50');await lrow.locator('[data-testid=send-offer]').click();await L.p.waitForURL(/msg=/);
i=await inbox(L.p);chk('Sending the offer clears Labor\'s to-do',!i.acts.some(t=>/Send an offer/.test(t)));

const J=await as('tech.jordan@example.com');i=await inbox(J.p);
chk('Freelancer is told about the offer',i.notes.some(t=>/New booking offer/.test(t)));
chk('Freelancer Action Required: answer the offer',i.acts.some(t=>/Answer booking offer/.test(t)));
await J.p.locator('[data-testid=notification]',{hasText:SHOW}).first().locator('button').click();await J.p.waitForURL(/\/schedule/);
chk('Opening a notification goes to the right page',/\/schedule/.test(J.p.url()));
await J.p.goto(B+'/schedule?v=agenda&d=2027-03-01');await J.p.locator('[data-testid=calendar-item]',{hasText:SHOW}).locator('[data-testid=confirm-offer]').click();await J.p.waitForSelector('text=Booking confirmed');
i=await inbox(J.p);chk('Confirming clears the freelancer\'s to-do',!i.acts.some(t=>/Answer booking offer/.test(t)));
chk('Opened notification is marked read',(await J.p.locator('[data-testid=notification][data-unread="1"]',{hasText:SHOW}).count())===0);

i=await inbox(L.p);chk('Labor is told the tech confirmed',i.notes.some(t=>/Jordan Reyes confirmed/.test(t)));
i=await inbox(P.p);chk('Production is told the crew is confirmed',i.notes.some(t=>/Jordan Reyes is confirmed/.test(t)));
i=await inbox(PL.p);chk('Planner gets no labor or pay notices',!i.notes.some(t=>/booking offer|confirmed A1|57/.test(t)));
if(await P.p.locator('[data-testid=mark-all-read]').count()){await Promise.all([P.p.waitForResponse(r=>r.request().method()==='POST'),P.p.click('[data-testid=mark-all-read]')]);await P.p.goto(B+'/notifications');}
chk('Mark all read clears unread',(await P.p.locator('[data-testid=notification][data-unread="1"]').count())===0);

const ja=await api('tech.jordan@example.com');const all=await ja.from('notifications').select('user_id');const me=(await ja.auth.getUser()).data.user.id;
chk('Each person can read only their own notifications',(all.data??[]).every(r=>r.user_id===me));
const cas=await api('outsider.casey@example.com');const eid=show.split('/events/')[1];const cn=await cas.from('notifications').select('id').eq('event_id',eid);
chk('Unrelated account gets nothing about the show',(cn.data??[]).length===0);
const bad=await ja.from('notifications').insert({user_id:me,kind:'x',title:'forged'}).select();chk('Notifications cannot be forged through the API',!!bad.error);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} notification checks`);process.exit(out.every(Boolean)?0:1);
