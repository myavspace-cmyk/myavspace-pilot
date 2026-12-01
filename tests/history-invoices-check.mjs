// History notes and crew invoices on the seeded Fall Client Mixer (past show, Coastline Crew Co).
// Repeatable: notes are upserts; the invoice is sent then voided. KEEP=1 leaves one open invoice for the demo.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW||'Fall Client Mixer';
const X=new Date().toISOString().slice(5,16).replace(/[-:T]/g,'');
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
try{
const S=await as('tech.sam@example.com'), L=await as('labor.taylor@example.com'), J=await as('tech.jordan@example.com');
chk('Freelancer menu has Invoices and History',/Invoices[\s\S]*History/.test(await S.p.locator('nav.nav').innerText()));
chk('Labor menu has History and Billing',/History[\s\S]*Billing/.test(await L.p.locator('nav.nav').innerText()));

// History: Sam shares a note, Taylor sees it, Jordan does not.
await S.p.goto(B+'/history');const sh=S.p.locator(`[data-testid=history-show][data-name="${SHOW}"]`);
chk('Crew sees the past show in History',await sh.count()===1);
if(!(await sh.locator('details').getAttribute('open')!==null))await sh.locator('summary').click();
await sh.locator('[data-testid=note-well]').fill('Load-in was smooth '+X);await sh.locator('[data-testid=note-improve]').fill('Label the DI boxes');await sh.locator('[data-testid=note-remember]').fill('Freight elevator closes at 6 PM');
await sh.locator('[data-testid=note-shared]').check();
let u=await submit(S.p,sh.locator('[data-testid=note-save]'));chk('Crew saves a shared note',/Notes saved/.test(u),u.split('?')[1]);
await L.p.goto(B+'/history');const lh=L.p.locator(`[data-testid=history-show][data-name="${SHOW}"]`);
chk('Labor company sees the shared crew note',(await lh.locator('[data-testid=shared-note]').allInnerTexts()).some(t=>t.includes('Load-in was smooth '+X)));
const ja=await api('tech.jordan@example.com');const jn=await ja.from('show_notes').select('went_well').ilike('went_well','%'+X+'%');
chk('Other crew cannot read the note',(jn.data??[]).length===0);
if(!(await lh.locator('details').getAttribute('open')!==null))await lh.locator('summary').click();
await lh.locator('[data-testid=note-well]').fill('Private labor note '+X);await lh.locator('[data-testid=note-shared]').uncheck();
u=await submit(L.p,lh.locator('[data-testid=note-save]'));chk('Labor saves a private note',/Notes saved/.test(u));
const sa=await api('tech.sam@example.com');const sn=await sa.from('show_notes').select('went_well').ilike('went_well','%Private labor note '+X+'%');
chk('Private note stays private',(sn.data??[]).length===0);
const bad=await sa.rpc('save_show_note',{p_event:(await sa.from('events').select('id').eq('name','Harborview Leadership Retreat')).data?.[0]?.id,p_well:'x',p_improve:null,p_remember:null,p_shared:false});
chk('Notes are blocked before a show ends',!!bad.error,bad.error?.message);

// Crew invoice: Sam submits hours, Taylor approves, Sam bills, Taylor sees it, Sam voids.
const so=(await sa.from('offers').select('id, events!inner(name)').eq('status','confirmed').eq('events.name',SHOW)).data?.[0];
const wh=(await sa.from('worked_hours').select('status').eq('offer_id',so.id)).data?.[0];
if(!wh){const r=await sa.rpc('submit_hours',{p_offer:so.id,p_in:'16:00',p_out:'22:30',p_break:30,p_note:null});chk('Crew submits hours',!r.error,r.error?.message);}
if(!wh||wh.status!=='approved'){const la=await api('labor.taylor@example.com');const r=await la.rpc('review_hours',{p_offer:so.id,p_approve:true,p_note:null});chk('Labor approves hours',!r.error,r.error?.message);}
const open=(await sa.from('crew_invoices').select('id, crew_invoice_items!inner(offer_id)').eq('status','sent').eq('crew_invoice_items.offer_id',so.id)).data??[];
for(const i of open)await sa.rpc('set_crew_invoice',{p_invoice:i.id,p_status:'void',p_note:null});
await S.p.goto(B+'/invoices');const row=S.p.locator('[data-testid=billable]',{hasText:SHOW});
chk('Approved shift is ready to bill',await row.count()===1);
await S.p.locator('[data-testid=bill-org]',{hasText:SHOW}).locator('[data-testid=bill-notes]').fill('Net 15 '+X);
u=await submit(S.p,S.p.locator('[data-testid=bill-org]',{hasText:SHOW}).locator('[data-testid=send-invoice]'));chk('Crew sends the invoice',/Invoice sent/.test(u),u.split('?')[1]);
const inv=S.p.locator('[data-testid=crew-invoice]',{hasText:'Net 15 '+X});const num=await inv.getAttribute('data-number');
chk('Invoice total is hours x rate',/\$300\.00/.test(await inv.locator('[data-testid=crew-invoice-total]').innerText()),await inv.locator('[data-testid=crew-invoice-total]').innerText());
chk('Billed shift leaves the ready list',await S.p.locator('[data-testid=billable]',{hasText:SHOW}).count()===0);
const dup=await sa.rpc('create_crew_invoice',{p_offers:[so.id],p_notes:null});chk('Same shift cannot be billed twice',!!dup.error,dup.error?.message);
await L.p.goto(B+'/billing');chk('Labor sees the crew invoice in Billing',await L.p.locator(`[data-testid=crew-invoice][data-number="${num}"]`).count()===1);
await L.p.goto(B+'/notifications');chk('Labor is notified of the invoice',(await L.p.locator('[data-testid=notification]').allInnerTexts()).some(t=>/Sam Ortiz sent an invoice/.test(t)));
const ca=await api('outsider.casey@example.com');const cv=await ca.from('crew_invoices').select('id').eq('number',num);chk('Unrelated company cannot see it',(cv.data??[]).length===0);
const jv=await ja.rpc('set_crew_invoice',{p_invoice:(await sa.from('crew_invoices').select('id').eq('number',num)).data[0].id,p_status:'paid',p_note:null});chk('Other crew cannot mark it paid',!!jv.error);
if(process.env.KEEP==='1'){chk('Left open for the demo',true,num);}
else{u=await submit(S.p,S.p.locator(`[data-testid=crew-invoice][data-number="${num}"]`).locator('[data-testid=void-invoice]'));chk('Crew voids the invoice',/voided/.test(u));
  chk('Voided shift is billable again',await S.p.locator('[data-testid=billable]',{hasText:SHOW}).count()===1);}
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} history and invoice checks`);await b.close();process.exit(out.every(Boolean)?0:1);
