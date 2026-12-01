// Lead check-in, sign-in sheet and signed sheet checks. Run after pilot-e2e on the same SHOW
// (Jordan Reyes confirmed through MAVS Ventures).
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url();};
const scope=(p,k)=>p.locator(`[data-testid=checkin-scope][data-scope=${k}]`);
try{
const P=await as('production.riley@example.com');const url=await openShow(P.p);const eventId=url.split('/events/')[1].split('?')[0];
chk('Production sees crew check-in with a Production Lead slot',(await scope(P.p,'production').count())===1&&/No lead yet/.test(await scope(P.p,'production').innerText()));
chk('Production admin sees no labor-only scope',(await scope(P.p,'labor').count())===0);
await scope(P.p,'production').locator('[data-testid=lead-select]').selectOption({label:'Riley Chen'});await scope(P.p,'production').locator('[data-testid=assign-lead]').click();await P.p.waitForSelector('text=Lead assigned');
chk('Production admin assigns the Production Lead',/Riley Chen \(you\)/.test(await scope(P.p,'production').locator('[data-testid=lead-name]').innerText()));

const L=await as('labor.taylor@example.com');await L.p.goto(url);
const lopts=await scope(L.p,'labor').locator('[data-testid=lead-select] option').allInnerTexts();
chk('Labor lead choices include confirmed crew',lopts.includes('Jordan Reyes')&&lopts.includes('Taylor Brooks'),lopts.join(', '));
await scope(L.p,'labor').locator('[data-testid=lead-select]').selectOption({label:'Jordan Reyes'});await scope(L.p,'labor').locator('[data-testid=assign-lead]').click();await L.p.waitForSelector('text=Lead assigned');
chk('Labor admin assigns a crew member as Labor Lead',/Jordan Reyes/.test(await scope(L.p,'labor').locator('[data-testid=lead-name]').innerText()));
chk('A non-lead admin gets no check-in buttons',(await L.p.locator('[data-testid=check-in]').count())===0);

const PL=await as('planner.avery@example.com');await PL.p.goto(url);chk('Planner sees no check-in section',(await PL.p.locator('[data-testid=checkin-box]').count())===0);

const J=await as('tech.jordan@example.com');await J.p.goto(url);
const jr=scope(J.p,'labor').locator('[data-testid=checkin-row]',{hasText:'Jordan Reyes'});
chk('Labor Lead sees their crew list',(await jr.count())===1);
await jr.locator('[data-testid=check-in]').click();await J.p.waitForSelector('text=Checked in.');
chk('Lead checks crew in with the current time',/\d:\d\d [AP]M/.test(await scope(J.p,'labor').locator('[data-testid=time-in-cell]').first().innerText()));
await scope(J.p,'labor').locator('[data-testid=check-out]').click();await J.p.waitForSelector('text=Checked out.');
chk('Lead checks crew out',/\d:\d\d [AP]M/.test(await scope(J.p,'labor').locator('[data-testid=time-out-cell]').first().innerText()));
let row=scope(J.p,'labor').locator('[data-testid=checkin-row]').first();
await row.locator('[data-testid=fix-times]').click();await row.locator('[data-testid=fix-in]').fill('07:55');await row.locator('[data-testid=fix-out]').fill('18:05');await row.locator('[data-testid=save-times]').click();
await J.p.waitForURL(/err=/);chk('Correction without a reason is refused',/reason/i.test(await J.p.innerText('main')));
row=scope(J.p,'labor').locator('[data-testid=checkin-row]').first();await row.locator('[data-testid=fix-times]').click();
await row.locator('[data-testid=fix-in]').fill('07:55');await row.locator('[data-testid=fix-out]').fill('18:05');await row.locator('[data-testid=fix-reason]').fill('Badge reader was down (QA)');await row.locator('[data-testid=save-times]').click();
await J.p.waitForSelector('text=Times corrected');
const rt=await scope(J.p,'labor').locator('[data-testid=checkin-row]').first().innerText();
chk('Lead corrects times with a reason',/7:55 AM/.test(rt)&&/6:05 PM/.test(rt)&&/Corrected/.test(rt));
const ja=await api('tech.jordan@example.com');const lg=await ja.from('attendance_log').select('action, old_in, new_in, reason').order('at');
chk('History keeps the original time',(lg.data??[]).some(x=>x.action==='correction'&&x.old_in&&x.new_in==='07:55:00'),JSON.stringify((lg.data??[]).map(x=>x.action)));

await P.p.goto(url);row=scope(P.p,'production').locator('[data-testid=checkin-row]',{hasText:'Jordan Reyes'});
await row.locator('[data-testid=fix-times]').click();await row.locator('[data-testid=fix-in]').fill('07:50');await row.locator('[data-testid=fix-out]').fill('18:10');await row.locator('[data-testid=fix-paper]').check();await row.locator('[data-testid=save-times]').click();
await P.p.waitForSelector('text=Paper sign-in times saved');
chk('Production Lead enters paper sign-in times',/Paper sign-in sheet/.test(await scope(P.p,'production').locator('[data-testid=checkin-row]').first().innerText()));

const sheetUrl=`${B}/events/${eventId}/sheet?date=2027-03-11&scope=`;
const scopeId=new URL(B+(await scope(P.p,'production').locator('[data-testid=print-sheet]').getAttribute('href'))).searchParams.get('scope');
const sp=await P.c.newPage();await sp.goto(sheetUrl+scopeId);
const st=await sp.innerText('body');chk('Sign-in sheet prints with crew, times and a signature column',/Crew sign-in sheet/.test(st)&&/Jordan Reyes/.test(st)&&/7:50 AM/.test(st)&&/Signature/.test(st));
chk('Sheet has a print / PDF button',(await sp.locator('[data-testid=print-now]').count())===1);
const r1=await PL.p.goto(sheetUrl+scopeId);chk('Planner cannot open the sign-in sheet',r1.status()===404);
const O=await as('outsider.casey@example.com');const r2=await O.p.goto(sheetUrl+scopeId);chk('Unrelated account cannot open the sign-in sheet',r2.status()===404);

await L.p.goto(url);await scope(L.p,'labor').locator('[data-testid=sheet-file]').setInputFiles({name:'signed-sheet-mar11.txt',mimeType:'text/plain',buffer:Buffer.from('Fictional signed sheet (QA)')});
await scope(L.p,'labor').locator('[data-testid=upload-sheet]').click();await L.p.waitForSelector('text=Signed sheet uploaded');
chk('Labor uploads the signed sheet for that date',(await scope(L.p,'labor').locator('[data-testid=signed-sheet]').count())===1);

await J.p.goto(B+'/schedule?v=agenda&d=2027-03-01');
chk('Tech sees their own check-in times',/7:50 AM/.test(await J.p.locator('[data-testid=calendar-item]',{hasText:SHOW}).locator('[data-testid=my-checkin]').innerText()));

const offer=(await ja.from('offers').select('id').eq('event_id',eventId).eq('status','confirmed')).data?.[0]?.id;
const sam=await api('tech.sam@example.com');const s1=await sam.rpc('record_attendance',{p_offer:offer,p_action:'in'});chk('Non-lead tech cannot check crew in',!!s1.error);
const tay=await api('labor.taylor@example.com');const t1=await tay.rpc('correct_attendance',{p_offer:offer,p_in:'06:00',p_out:null,p_reason:'x',p_paper:false});chk('Labor admin who is not the lead cannot change times',!!t1.error);
const pla=await api('planner.avery@example.com');const pa=await pla.from('attendance').select('*');chk('Planner cannot read check-in times',(pa.data??[]).length===0);
const ou=await api('outsider.casey@example.com');const oa=await ou.from('attendance').select('*');const ol=await ou.from('show_leads').select('*').eq('event_id',eventId);
chk('Unrelated account cannot read check-in times or leads',(oa.data??[]).length===0&&(ol.data??[]).length===0);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} check-in checks`);process.exit(out.every(Boolean)?0:1);
