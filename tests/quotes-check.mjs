// Quote builder and invoices. Needs a fresh SHOW with no quote yet.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const openShow=async p=>{await p.goto(B+'/');await p.locator('[data-testid=event-card]',{hasText:SHOW}).click();await p.waitForSelector('[data-testid=event-name]');return p.url().split('?')[0];};
const card=p=>p.locator('[data-testid=quote-card]').first();
try{
const P=await as('production.riley@example.com');const show=await openShow(P.p);const eventId=show.split('/events/')[1];const money=show+'/money';
await P.p.click('[data-testid=open-money]');await P.p.waitForURL(/\/money/);
await P.p.fill('[data-testid=q-title]','AV production (QA)');
await P.p.fill('[data-testid=label-0]','General session AV package');await P.p.fill('[data-testid=qty-0]','1');await P.p.fill('[data-testid=rate-0]','4000');
await P.p.fill('[data-testid=label-1]','A1 Audio Engineer (hours)');await P.p.fill('[data-testid=qty-1]','10');await P.p.fill('[data-testid=rate-1]','85');
await P.p.fill('[data-testid=q-tax]','8');await P.p.click('[data-testid=q-save-draft]');await P.p.waitForURL(/msg=Draft/);
chk('Production saves a draft quote with lines and tax',/\$5,238\.00/.test(await card(P.p).locator('[data-testid=doc-total]').innerText())&&/draft/i.test(await card(P.p).locator('[data-testid=quote-card-status]').innerText()));
const PL=await as('planner.avery@example.com');await PL.p.goto(money);
chk('Planner cannot see the draft',(await PL.p.locator('[data-testid=quote-card]').count())===0);
const pla=await api('planner.avery@example.com');chk('Planner API cannot read the draft',((await pla.from('quotes').select('id').eq('event_id',eventId)).data??[]).length===0);
await P.p.goto(money);await card(P.p).locator('[data-testid=q-send]').click();await P.p.waitForURL(/msg=Quote/);
await PL.p.goto(money);chk('Planner sees the sent quote, rev 1',/rev 1/.test(await card(PL.p).innerText())&&/\$5,238\.00/.test(await card(PL.p).innerText()));
await card(PL.p).locator('[data-testid=quote-changes-toggle]').click();await card(PL.p).locator('[data-testid=quote-changes-note]').fill('Lower the AV package (QA)');await card(PL.p).locator('[data-testid=quote-changes-send]').click();await PL.p.waitForURL(/msg=Changes/);
await P.p.goto(money);chk('Production sees the requested changes',/Lower the AV package/.test(await card(P.p).locator('[data-testid=quote-change-note]').innerText()));
await card(P.p).locator('[data-testid=rate-0]').fill('3800');await card(P.p).locator('[data-testid=q-send]').click();await P.p.waitForURL(/msg=Quote/);
const ct=await card(P.p).innerText();chk('Revision 2 is sent and history keeps rev 1',/rev 2/.test(ct)&&/\$5,022\.00/.test(ct)&&/rev 1 \$5,238\.00/.test(await card(P.p).locator('[data-testid=quote-history]').innerText()));
const qid=(await pla.from('quotes').select('id').eq('event_id',eventId)).data?.[0]?.id;
const st=await pla.rpc('approve_quote_rev',{p_quote:qid,p_rev:1});chk('Approving an old revision is refused',!!st.error&&/revision 2/.test(st.error.message),st.error?.message);
await PL.p.goto(money);await card(PL.p).locator('[data-testid=approve-quote-rev]').click();await PL.p.waitForURL(/msg=Quote/);
chk('Planner approves rev 2',/approved/i.test(await card(PL.p).locator('[data-testid=quote-card-status]').innerText()));
await PL.p.goto(show);chk('Show page shows the quote approved',/approved/i.test(await PL.p.locator('[data-testid=quote-status]').innerText()));

await P.p.goto(money);await P.p.click('[data-testid=new-invoice]');await P.p.selectOption('[data-testid=inv-kind]','deposit');
for (let i=0;i<8;i++){await P.p.locator(`form [data-testid=label-${i}]`).last().fill('');}
await P.p.locator('form [data-testid=label-0]').last().fill('Deposit, 50% of approved quote');await P.p.locator('form [data-testid=qty-0]').last().fill('1');await P.p.locator('form [data-testid=rate-0]').last().fill('2511');
await P.p.click('[data-testid=inv-send]');await P.p.waitForURL(/msg=Invoice/);
await PL.p.goto(money);chk('Planner sees the deposit invoice',/deposit invoice/.test(await PL.p.locator('[data-testid=invoice-card]').first().innerText())&&/\$2,511\.00/.test(await PL.p.locator('[data-testid=sum-invoiced]').innerText()));
chk('Planner has no pay button (billing off)',(await PL.p.locator('[data-testid=mark-paid]').count())===0&&/Online payment is off/.test(await PL.p.innerText('main')));
const ip=await pla.rpc('set_invoice_status',{p_invoice:(await pla.from('invoices').select('id').eq('event_id',eventId)).data?.[0]?.id,p_status:'paid',p_note:null});chk('Planner cannot mark invoices paid',!!ip.error);
await P.p.goto(money);await P.p.locator('[data-testid=paid-note]').fill('Check #1042 (QA)');await P.p.click('[data-testid=mark-paid]');await P.p.waitForURL(/msg=Recorded/);
chk('Production records the payment',/\$2,511\.00/.test(await P.p.locator('[data-testid=sum-paid]').innerText())&&/\$2,511\.00/.test(await P.p.locator('[data-testid=sum-balance]').innerText()));
await P.p.click('[data-testid=new-invoice]');
const sugg=await P.p.locator('form [data-testid=label-0]').last().inputValue();const less=await P.p.locator('form [data-testid=rate-1]').last().inputValue();
chk('Final invoice is pre-filled with the quote less amounts invoiced',/Approved quote Q-\d+ rev 2/.test(sugg)&&Number(less)===-2511,`${sugg} / ${less}`);
await P.p.click('[data-testid=inv-send]');await P.p.waitForURL(/msg=Invoice/);
chk('Final invoice total is the remaining balance',/\$2,511\.00/.test(await P.p.locator('[data-testid=invoice-card]').nth(1).locator('[data-testid=doc-total]').innerText())&&/\$5,022\.00/.test(await P.p.locator('[data-testid=sum-invoiced]').innerText()));
await PL.p.goto(B+'/billing');chk('Planner Billing lists the show invoices',(await PL.p.locator('[data-testid=billing-row]',{hasText:SHOW}).count())===2);

const L=await as('labor.taylor@example.com');const r1=await L.p.goto(money);chk('Labor cannot open quote & invoices',r1.status()===404);
const tay=await api('labor.taylor@example.com');chk('Labor API cannot read quotes or invoices',((await tay.from('invoices').select('id').eq('event_id',eventId)).data??[]).length===0&&((await tay.from('quotes').select('id').eq('event_id',eventId)).data??[]).length===0);
const O=await as('outsider.casey@example.com');const r2=await O.p.goto(money);chk('Unrelated account cannot open quote & invoices',r2.status()===404);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} quote checks`);process.exit(out.every(Boolean)?0:1);
