// Change requests after quote approval. Needs a fresh SHOW whose quote is not yet approved.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url();};
const row=p=>p.locator('[data-testid=change-row]').first();
try{
const PL=await as('planner.avery@example.com');const url=await openShow(PL.p);const eventId=url.split('/events/')[1].split('?')[0];
chk('Change requests wait for quote approval',/open after the quote is approved/.test(await PL.p.locator('[data-testid=changes-box]').innerText()));
await PL.p.click('[data-testid=approve-quote]');await PL.p.waitForURL(/msg=/);
await PL.p.click('[data-testid=new-change]');await PL.p.fill('[data-testid=change-title]','Add a breakout room (QA)');await PL.p.fill('[data-testid=change-details]','Room 204, 20 seats, one projector');
await PL.p.click('[data-testid=send-change-request]');await PL.p.waitForURL(/msg=Change/);
chk('Planner requests a change',/waiting on production/i.test(await row(PL.p).locator('[data-testid=change-status]').innerText()));

const P=await as('production.riley@example.com');await P.p.goto(url);
const fill=async(price)=>{const r=row(P.p);await r.locator('[data-testid=line-label-0]').fill('Projector package');await r.locator('[data-testid=line-qty-0]').fill('1');await r.locator('[data-testid=line-rate-0]').fill(String(price));
  await r.locator('[data-testid=line-label-1]').fill('V1 Video Engineer');await r.locator('[data-testid=line-qty-1]').fill('10');await r.locator('[data-testid=line-rate-1]').fill('95');
  await r.locator('[data-testid=tax-rate]').fill('10');await r.locator('[data-testid=crew-need]').fill('1 V1 Video Engineer, 10 h');await r.locator('[data-testid=internal-note-input]').fill('Margin 30% (QA)');
  await r.locator('[data-testid=send-revision]').click();await P.p.waitForURL(/msg=Revision/);};
await fill(850);
chk('Production prepares revision 1 with price lines and tax',/\$1,980\.00/.test(await row(P.p).locator('[data-testid=change-total]').innerText()));
chk('Production sees its internal note',/Margin 30%/.test(await row(P.p).locator('[data-testid=internal-note]').innerText()));

await PL.p.goto(url);const pt=await row(PL.p).innerText();
chk('Planner sees revision 1 and its total',/Revision 1/.test(pt)&&/\$1,980\.00/.test(pt));
chk('Planner does not see the internal note',!/Margin 30%/.test(await PL.p.innerText('main')));
await row(PL.p).locator('[data-testid=revise-toggle]').click();await row(PL.p).locator('[data-testid=revise-note]').fill('Can the projector be less? (QA)');await row(PL.p).locator('[data-testid=send-revise]').click();await PL.p.waitForURL(/msg=Revisions/);
await P.p.goto(url);chk('Production sees what the planner asked',/Can the projector be less/.test(await row(P.p).innerText()));
await fill(800);
chk('Revision 2 replaces revision 1',/Revision 2 \(replaces revision 1\)/.test(await row(P.p).innerText())&&/\$1,925\.00/.test(await row(P.p).locator('[data-testid=change-total]').innerText()));

const pla=await api('planner.avery@example.com');const cid=(await pla.from('change_requests').select('id').eq('event_id',eventId)).data?.[0]?.id;
const stale=await pla.rpc('respond_change',{p_change:cid,p_rev:1,p_action:'approve',p_note:null});chk('Approving a replaced revision is refused',!!stale.error&&/revision 2/i.test(stale.error.message),stale.error?.message);
const notes=await pla.from('change_notes').select('*');chk('Planner cannot read internal notes through the API',(notes.data??[]).length===0);
const prodApi=await api('production.riley@example.com');const pr=await prodApi.rpc('respond_change',{p_change:cid,p_rev:2,p_action:'approve',p_note:null});chk('Production cannot approve on the planner\'s behalf',!!pr.error);
const pp=await pla.rpc('propose_change',{p_change:cid,p_lines:[{label:'x',qty:1,rate:1}],p_tax:0,p_crew_need:null,p_impact:null,p_note:null});chk('Planner cannot write revisions',!!pp.error);

await PL.p.goto(url);await row(PL.p).locator('[data-testid=approve-change]').click();await PL.p.waitForURL(/msg=Change/);
chk('Planner approves revision 2',/approved/i.test(await row(PL.p).locator('[data-testid=change-status]').innerText()));
chk('Revised total = original + approved changes',/\$2,925\.00/.test(await PL.p.locator('[data-testid=revised-total-amount]').innerText()),await PL.p.locator('[data-testid=revised-total]').innerText());
const q=(await pla.from('quotes').select('amount').eq('event_id',eventId)).data?.[0];chk('Original quote is unchanged',Number(q?.amount)===1000);

await P.p.goto(url);await row(P.p).locator('[data-testid=change-add-position]').click();await row(P.p).locator('[data-testid=change-position-name]').fill('V1 Video Engineer');await row(P.p).locator('[data-testid=change-position-add]').click();await P.p.waitForURL(/msg=Position/);
chk('Approved change sends a staffing request',/Approved · Crew pending/.test(await row(P.p).locator('[data-testid=change-position]').innerText()));
chk('New position shows in staffing',(await P.p.locator('[data-testid=staffing-row]',{hasText:'V1 Video Engineer'}).count())===1);

const tay=await api('labor.taylor@example.com');const tc=await tay.from('change_requests').select('*').eq('event_id',eventId);const tr=await tay.from('change_revisions').select('*').eq('event_id',eventId);
chk('Labor cannot read change requests or prices',(tc.data??[]).length===0&&(tr.data??[]).length===0);
const ou=await api('outsider.casey@example.com');const oc=await ou.from('change_requests').select('*').eq('event_id',eventId);chk('Unrelated account cannot read change requests',(oc.data??[]).length===0);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} change checks`);process.exit(out.every(Boolean)?0:1);
