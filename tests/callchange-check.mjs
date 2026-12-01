// Call change, replacement and worked-hours checks. Run after pilot-e2e on the same SHOW
// (Jordan Reyes confirmed at $57.50 on the A1 Audio Engineer spot).
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url();};
const agendaCard=(p)=>p.locator('[data-testid=calendar-item]',{hasText:SHOW});
try{
// 1. Labor changes Jordan's confirmed call.
const L=await as('labor.taylor@example.com');const url=await openShow(L.p);
const row=L.p.locator('[data-testid=offer-row]',{hasText:'Jordan Reyes'});
await row.locator('[data-testid=change-call-toggle]').click();
await row.locator('[data-testid=new-call]').fill('06:30');await row.locator('input[name=hours]').fill('11');
await row.locator('input[name=location]').fill('Ballroom B');await row.locator('input[name=reason]').fill('Client moved doors earlier (QA)');
await row.locator('[data-testid=send-change]').click();await L.p.waitForSelector('text=Call change sent');
chk('Labor sends a call change',/change pending/i.test(await L.p.locator('[data-testid=offer-row]',{hasText:'Jordan Reyes'}).innerText()));

// 2. Jordan sees previous vs revised and says unavailable.
const J=await as('tech.jordan@example.com');await J.p.goto(B+'/schedule?v=agenda&d=2027-03-01');
let cc=agendaCard(J.p).locator('[data-testid=call-change]');
const cct=await cc.innerText().catch(()=>'' );
chk('Freelancer sees previous and revised call',/8:00/.test(cct)&&/6:30/.test(cct)&&/Ballroom B/.test(cct),cct.replace(/\s+/g,' ').slice(0,140));
await cc.locator('[data-testid=unavailable]').click();await J.p.waitForSelector('text=told you');
await J.p.reload();chk('Unavailable booking leaves the freelancer calendar as confirmed',(await agendaCard(J.p).count())===0||!/confirmed/i.test(await agendaCard(J.p).locator('[data-testid=calendar-status]').innerText()));

// 3. Production sees the open spot (no rates); labor sends replacement at original rate.
const P=await as('production.riley@example.com');await P.p.goto(url);
chk('Production sees the spot needs a replacement',(await P.p.locator('[data-testid=needs-replacement]').count())===1);
chk('Production page still shows no pay',!(await P.p.innerText('main')).includes('57.50'));
await L.p.goto(url);const srow=L.p.locator('[data-testid=staffing-row]',{hasText:'A1 Audio Engineer'});
chk('Replacement pay defaults to the original rate',(await srow.locator('[data-testid=pay-input]').inputValue())==='57.5');
chk('Button reads Send replacement offer',/replacement/i.test(await srow.locator('[data-testid=send-offer]').innerText()));
await srow.locator('[data-testid=freelancer-select]').selectOption({label:'Sam Ortiz'});await srow.locator('[data-testid=send-offer]').click();
await L.p.waitForSelector('text=Booking offer sent');
const samRow=await L.p.locator('[data-testid=offer-row]',{hasText:'Sam Ortiz'}).innerText();
chk('Replacement offer carries the revised call',/replacement/i.test(samRow)&&/6:30/.test(samRow),samRow.replace(/\s+/g,' '));

// 4. Sam confirms; roster shows Sam at the revised call.
const S=await as('tech.sam@example.com');await S.p.goto(B+'/schedule?v=agenda&d=2027-03-01');
const sc=agendaCard(S.p);chk('Replacement sees revised call and original rate',/6:30/.test(await sc.innerText())&&/57\.50/.test(await sc.innerText()));
await sc.locator('[data-testid=confirm-offer]').click();await S.p.waitForSelector('text=Booking confirmed');
await S.p.reload();chk('Replacement confirmed on own calendar after refresh',/confirmed/i.test(await agendaCard(S.p).locator('[data-testid=calendar-status]').innerText()));
await P.p.goto(url);const rr=P.p.locator('[data-testid=roster-row]',{hasText:'Sam Ortiz'});
chk('Roster shows the replacement confirmed at the revised call',(await rr.count())===1&&/6:30/.test(await rr.innerText())&&/confirmed/i.test(await rr.innerText()));
chk('Open-spot notice clears once the replacement confirms',(await P.p.locator('[data-testid=needs-replacement]').count())===0);

// 5. Sam submits hours; labor asks a correction, Sam fixes, labor approves.
await S.p.goto(B+'/schedule?v=agenda&d=2027-03-01');await agendaCard(S.p).locator('[data-testid=hours-toggle]').click();
await agendaCard(S.p).locator('[data-testid=time-in]').fill('06:30');await agendaCard(S.p).locator('[data-testid=time-out]').fill('18:00');
await agendaCard(S.p).locator('input[name=break]').fill('30');await agendaCard(S.p).locator('[data-testid=submit-hours]').click();
await S.p.waitForSelector('text=Worked hours submitted');
chk('Freelancer submits worked hours',/11 h/.test(await agendaCard(S.p).locator('[data-testid=worked-status]').innerText()));
await L.p.goto(url);let hr=L.p.locator('[data-testid=hours-row]',{hasText:'Sam Ortiz'});
chk('Labor sees booked vs worked',/11 h/.test(await hr.innerText())&&/submitted/i.test(await hr.innerText()));
await hr.locator('summary',{hasText:'correction'}).click();await hr.locator('input[name=note]').fill('Break was 60 min (QA)');await hr.locator('button',{hasText:'Send'}).click();
await L.p.waitForURL(/msg=/);
await S.p.goto(B+'/schedule?v=agenda&d=2027-03-01');chk('Freelancer sees the correction note',(await agendaCard(S.p).innerText()).includes('Break was 60 min'));
await agendaCard(S.p).locator('input[name=break]').fill('60');await agendaCard(S.p).locator('[data-testid=submit-hours]').click();await S.p.waitForSelector('text=Worked hours submitted');
await L.p.goto(url);hr=L.p.locator('[data-testid=hours-row]',{hasText:'Sam Ortiz'});await hr.locator('[data-testid=approve-hours]').click();await L.p.waitForURL(/msg=/);
hr=L.p.locator('[data-testid=hours-row]',{hasText:'Sam Ortiz'});chk('Labor approves corrected hours',/10\.5 h/.test(await hr.innerText())&&/approved/i.test(await hr.locator('[data-testid=hours-status]').innerText()));

// 6. Privacy: planner and outsider see no pay, hours or call-change history.
const pl=await api('planner.avery@example.com');
const wh=await pl.from('worked_hours').select('*');const ch=await pl.from('call_changes').select('*');const op=await pl.from('offer_pay').select('*');
chk('Planner cannot read worked hours, call changes or pay',(wh.data??[]).length===0&&(ch.data??[]).length===0&&(op.data??[]).length===0);
const ou=await api('outsider.casey@example.com');const ow=await ou.from('worked_hours').select('*');const oc=await ou.from('call_changes').select('*');
chk('Unrelated account cannot read worked hours or call changes',(ow.data??[]).length===0&&(oc.data??[]).length===0);
const jw=await (await api('tech.jordan@example.com')).rpc('submit_hours',{p_offer:'00000000-0000-0000-0000-000000000000',p_in:'08:00',p_out:'10:00',p_break:0,p_note:null});
chk('Hours cannot be submitted for someone else\'s booking',!!jw.error);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} call-change checks`);process.exit(out.every(Boolean)?0:1);
