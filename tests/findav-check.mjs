// Find AV Services: planner search, multi-company request, production reply, compare and select. Creates its own fictional event.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const T='QA Find '+new Date().toISOString().slice(5,16).replace(/[-:T]/g,'');
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function as(email){const c=await b.newContext({viewport:{width:1280,height:900}});const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return {p,c};}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
const inbox=async(p,t)=>{await p.goto(B+'/notifications');return {acts:await p.locator('[data-testid=action-item]').allInnerTexts(),notes:await p.locator('[data-testid=notification]',{hasText:t}).allInnerTexts()};};
try{
console.log('Event: '+T);
const PL=await as('planner.avery@example.com');await PL.p.goto(B+'/find-av');
await PL.p.locator('[data-testid=need][value="Audio and microphones"]').check();await PL.p.fill('[data-testid=search-city]','Chicago, IL');
await Promise.all([PL.p.waitForURL(/need=/),PL.p.click('[data-testid=search-av]')]);
const bl=PL.p.locator('[data-testid=av-company][data-name="Brightline Productions"]'),nl=PL.p.locator('[data-testid=av-company][data-name="Northlight Productions"]');
chk('Search lists matching production companies',await bl.count()===1&&await nl.count()===1);
chk('Full and partial matches are labeled',/Full match/.test(await bl.locator('[data-testid=match]').innerText())&&/Partial/.test(await nl.locator('[data-testid=match]').innerText()));
await bl.locator('[data-testid=pick-company]').check();await nl.locator('[data-testid=pick-company]').check();
await PL.p.fill('[data-testid=brief-title]',T);await PL.p.fill('[data-testid=brief-venue]','Lakeview Hall');
await PL.p.fill('[data-testid=brief-start]','2027-04-10');await PL.p.fill('[data-testid=brief-end]','2027-04-11');await PL.p.fill('[data-testid=brief-note]','Two ballrooms plus a keynote stage');
let u=await submit(PL.p,PL.p.locator('[data-testid=send-requests]'));chk('Planner sends one request to two companies',/Quote requests sent/.test(u),u.split('?')[1]);
const brief=PL.p.locator('[data-testid=brief]',{hasText:T});
chk('Both requests show as Quote requested',await brief.locator('[data-testid=planner-request]').count()===2&&(await brief.locator('[data-testid=request-status]').allInnerTexts()).every(t=>/requested/i.test(t)));

const P=await as('production.riley@example.com');let i=await inbox(P.p,T);
chk('Production is notified of the request',i.notes.some(t=>/New quote request/.test(t)));
chk('Production Action Required: answer the request',i.acts.some(t=>t.includes('Answer quote request: '+T)));
await P.p.goto(B+'/requests');const inc=P.p.locator('[data-testid=incoming-request]',{hasText:T});
chk('Production sees the brief and the planner note',await inc.count()===1&&/Two ballrooms/.test(await inc.locator('[data-testid=planner-note]').innerText()));
await inc.locator('[data-testid=qr-total]').fill('18500');await inc.locator('[data-testid=qr-scope]').fill('Audio, lighting and keynote LED wall, two days, crew included');
u=await submit(P.p,inc.locator('[data-testid=qr-send]'));chk('Production sends a quote',/Quote sent/.test(u),u.split('?')[1]);
chk('Production sees its quote as sent',/quote sent/i.test(await P.p.locator('[data-testid=incoming-request]',{hasText:T}).locator('[data-testid=incoming-status]').innerText()));

const pr=await api('production.riley@example.com');const all=await pr.from('quote_requests').select('production_org, briefs!inner(title)').eq('briefs.title',T);
chk('Production sees only its own request, not other bids',(all.data??[]).length===1);
const cas=await api('outsider.casey@example.com');const cb=await cas.from('briefs').select('id').eq('title',T);chk('Another planner cannot see the request',(cb.data??[]).length===0);
const ja=await api('tech.jordan@example.com');const jb=await ja.from('quote_requests').select('id');chk('Freelancers see no quote requests',(jb.data??[]).length===0);
const forged=await pr.rpc('select_quote_request',{p_req:(all.data??[{}])[0]?.id??'00000000-0000-0000-0000-000000000000'});chk('Production cannot select itself',!!forged.error);

i=await inbox(PL.p,T);chk('Planner is told a quote arrived',i.notes.some(t=>/Brightline Productions sent a quote/.test(t)));
chk('Planner Action Required: compare quotes',i.acts.some(t=>t.includes('Compare quotes: '+T)));
await PL.p.goto(B+'/requests');const br=PL.p.locator('[data-testid=brief]',{hasText:T});
const blr=br.locator('[data-testid=planner-request][data-co="Brightline Productions"]');
chk('Planner sees the quote total and scope',/18,500/.test(await blr.innerText())&&/keynote LED wall/.test(await blr.innerText()));
u=await submit(PL.p,blr.locator('[data-testid=select-quote]'));
chk('Selecting a company opens the new show',/\/events\//.test(u)&&/Company selected/.test(u));
const main=await PL.p.locator('main').innerText();
chk('New show carries the event details',main.includes(T)&&/Lakeview Hall/.test(main));
chk('Quote is already approved',/approved/i.test(main)&&await PL.p.locator('[data-testid=approve-quote]').count()===0&&/18,500/.test(main));
await PL.p.goto(B+'/requests');const br2=PL.p.locator('[data-testid=brief]',{hasText:T});
chk('Request shows Company selected',/Company selected/i.test(await br2.locator('[data-testid=brief-status]').innerText()));
chk('Other company is marked not selected',/not selected/i.test(await br2.locator('[data-testid=planner-request][data-co="Northlight Productions"]').locator('[data-testid=request-status]').innerText()));
i=await inbox(P.p,T);chk('Production is told it was selected',i.notes.some(t=>/You were selected/.test(t)));
await P.p.goto(B+'/');chk('Show appears on production\'s Shows page',await P.p.locator('[data-testid=event-card]',{hasText:T}).count()===1);
await P.p.goto(B+'/requests');chk('Production admin can edit the directory listing',await P.p.locator('[data-testid=save-listing]').count()===1);
const J=await as('tech.jordan@example.com');await J.p.goto(B+'/find-av');chk('Find AV Services is planners only',/for event planners/.test(await J.p.locator('main').innerText()));
const jd=await ja.rpc('av_directory',{p_needs:[],p_city:'',p_q:''});chk('Directory search is refused to non-planners through the API',!!jd.error);
}catch(e){chk('Script ran to the end',false,String(e).slice(0,300));}
await b.close();console.log(`${out.filter(Boolean).length}/${out.length} find-av checks`);process.exit(out.every(Boolean)?0:1);
