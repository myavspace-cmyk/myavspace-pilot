// Master AV Position Directory step 4: position-based staffing on a QA show (Brightline -> Coastline Crew Co),
// responsibilities + assignment notes, ranked matches with conflict flags, verified-certification gate, no auto-confirm,
// requirements on gigs, planner sees requirements but not crew. Restores Sam (CAM only, no added certs, offers declined).
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, SHOW=process.env.SHOW||'QA Check Show 17';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
const TAG='QA'+Date.now().toString().slice(-6);
const sa=await api('tech.sam@example.com'), ta=await api('labor.taylor@example.com'), ra=await api('production.riley@example.com');
const samId=(await sa.auth.getUser()).data.user.id;
const {data:ev}=await ra.from('events').select('id,start_date').eq('name',SHOW).single();
const {data:pos}=await sa.from('av_positions').select('id,acronym,title,overview,department_id,qualification_required');
const A2=pos.find(x=>x.acronym==='A2'), CAM=pos.find(x=>x.acronym==='CAM'), HR=pos.find(x=>x.acronym==='HR');
const {data:hrCert}=await sa.from('av_position_certifications').select('certification_id,av_certifications(name)').eq('position_id',HR.id).eq('required',true).limit(1).single();
const {data:dante}=await sa.from('av_skills').select('id,name').eq('name','Dante').single();
const createdOffers=[];let certId=null;
try{
  await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id,level:'advanced',years:5},{position_id:A2.id,level:'intermediate',years:3}],p_preferred:CAM.id});
  // 1. Production adds a position from the directory
  const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,'production.riley@example.com');
  const url=B+'/events/'+ev.id;await p.goto(url);
  const form=p.locator('[data-testid=position-request-form]');
  chk('Production sees the directory position form',await form.isVisible());
  await p.selectOption('[data-testid=pr-dept]',{label:'Audio'});await p.fill('[data-testid=pr-search]','A2');
  const opts=await p.locator('[data-testid=pr-position] option').allTextContents();
  chk('Department + search narrow the position list',opts.some(t=>t==='A2 — Audio Technician')&&opts.length<=4,opts.join(' | '));
  await p.selectOption('[data-testid=pr-position]',A2.id);
  chk('The master responsibility shows when a position is chosen',(await p.locator('[data-testid=pr-responsibility]').innerText()).includes(A2.overview));
  await p.selectOption('[data-testid=pr-assignment]','load_in');await p.selectOption('[data-testid=pr-level]','intermediate');
  await p.fill('[data-testid=pr-room]',TAG+' Ballroom');await p.click('[data-testid=pr-skills-toggle]');await p.locator(`[data-testid=pr-skill][data-name="Dante"]`).check();
  await p.fill('[data-testid=pr-extra]',TAG+' bring a console laptop');
  let u=await submit(p,p.locator('[data-testid=pr-add]'));chk('Position request saves',/Position added/.test(u),u.split('?')[1]);
  const {data:rq}=await ra.from('staffing_requests').select('*').eq('event_id',ev.id).eq('room',TAG+' Ballroom').single();
  chk('Request stores position, level, skills, assignment, room and notes',rq.position_id===A2.id&&rq.position==='A2 — Audio Technician'&&rq.min_level==='intermediate'&&rq.req_skills.includes(dante.id)&&rq.assignment_type==='load_in'&&rq.extra_responsibilities.includes(TAG));
  const {data:a2now}=await sa.from('av_positions').select('overview').eq('id',A2.id).single();chk('Assignment notes do not change the master responsibility',a2now.overview===A2.overview);
  const row=p.locator('[data-testid=staffing-row]',{hasText:TAG+' Ballroom'});
  await row.locator('[data-testid=staffing-reqs] summary').click();
  const rt=await row.locator('[data-testid=staffing-reqs]').innerText();
  chk('Staffing row shows responsibilities, assignment notes and requirements',rt.includes(A2.overview)&&rt.includes(TAG+' bring a console laptop')&&rt.includes('Dante')&&rt.includes('Intermediate')&&(await row.innerText()).includes('Load-in'));
  // Safety-sensitive position
  const hr=await ra.rpc('create_position_request',{p_event:ev.id,p_position_id:HR.id,p_date:ev.start_date,p_call:'06:00',p_hours:8,p_headcount:1,p_min_level:'',p_req_skills:[],p_req_certs:[],p_assignment_type:'load_in',p_room:TAG+' Rig',p_extra:''});
  chk('Safety-sensitive position request saves',!hr.error,hr.error?.message);
  const bad=await ta.rpc('create_position_request',{p_event:ev.id,p_position_id:A2.id,p_date:ev.start_date,p_call:'06:00',p_hours:8,p_headcount:1,p_min_level:'',p_req_skills:[],p_req_certs:[],p_assignment_type:'',p_room:'',p_extra:''});
  chk('Only the production company can add positions',!!bad.error);
  // Route both to Coastline
  for(const room of [TAG+' Ballroom',TAG+' Rig']){await p.goto(url);const r=p.locator('[data-testid=staffing-row]',{hasText:room});await r.locator('[data-testid=labor-select]').selectOption({label:'Coastline Crew Co'});u=await submit(p,r.locator('[data-testid=route-staffing]'));}
  const {data:rr}=await ra.from('staffing_requests').select('id,room,status').eq('event_id',ev.id).like('room',TAG+'%');
  const a2Req=rr.find(x=>x.room.endsWith('Ballroom')), hrReq=rr.find(x=>x.room.endsWith('Rig'));
  chk('Both positions routed to the labor company',rr.length===2&&rr.every(x=>x.status==='routed'),JSON.stringify(rr.map(x=>x.status)));
  // 2. Labor: matches and the certification gate
  const m=await ta.rpc('staffing_matches',{p_request:a2Req.id});
  const samM=(m.data??[]).find(x=>x.user_id===samId);
  chk('Matches rank people with the position first',samM?.has_position&&(m.data??[]).findIndex(x=>x.user_id===samId)<=(m.data??[]).findIndex(x=>!x.has_position||x.user_id===samId)+(m.data??[]).filter(x=>x.has_position&&x.score>samM.score).length,JSON.stringify((m.data??[]).slice(0,4).map(x=>[x.full_name,x.score])));
  chk('Missing required specialization is flagged',samM&&(samM.missing_skills.length===0||samM.missing_skills.includes('Dante')));
  const outsiderM=await sa.rpc('staffing_matches',{p_request:a2Req.id});chk('Only the assigned labor company sees matches',!!outsiderM.error);
  const lc=await b.newContext({viewport:{width:1280,height:900}});const lp=await login(lc,'labor.taylor@example.com');await lp.goto(url);
  const lrow=lp.locator('[data-testid=staffing-row]',{hasText:TAG+' Ballroom'});
  await lrow.locator('[data-testid=matches] summary').click();
  const firstMatch=await lrow.locator('[data-testid=match-row]').first().getAttribute('data-name');
  chk('Labor sees ranked suggested crew on the show page',await lrow.locator('[data-testid=match-row]').count()>=1&&!!firstMatch,firstMatch);
  chk('Sam is flagged as qualified for A2',(await lrow.locator('[data-testid=match-row]',{hasText:'Sam'}).innerText()).includes('Qualified position'));
  const hrow=lp.locator('[data-testid=staffing-row]',{hasText:TAG+' Rig'});
  const samOpt=hrow.locator('[data-testid=freelancer-select] option',{hasText:'Sam'});
  chk('Unqualified crew are disabled for a safety-sensitive position',await samOpt.isDisabled()&&(await samOpt.innerText()).includes('needs verified certification'));
  const off1=await ta.rpc('send_offer',{p_request:hrReq.id,p_freelancer:samId,p_pay:40});
  chk('Backend refuses an offer without a verified certification',!!off1.error&&/verified certification/.test(off1.error.message),off1.error?.message);
  // Self-reported does not count; verified does.
  await sa.rpc('add_my_certification',{p_cert:hrCert.certification_id,p_name:'',p_issuer:'ETCP',p_issued:null,p_expires:'2030-01-01',p_doc:null});
  const {data:mc}=await sa.from('user_certifications').select('id,status').eq('certification_id',hrCert.certification_id).is('removed_at',null).order('created_at',{ascending:false}).limit(1).single();certId=mc.id;
  const off2=await ta.rpc('send_offer',{p_request:hrReq.id,p_freelancer:samId,p_pay:40});chk('A self-reported certification is not enough',!!off2.error&&mc.status==='self_reported');
  const self=await sa.rpc('review_certification',{p_id:certId,p_status:'verified'});chk('Technicians cannot verify their own certification',!!self.error);
  const rv=await ta.rpc('review_certification',{p_id:certId,p_status:'verified'});chk('Labor admin verifies the certification',!rv.error,rv.error?.message);
  const off3=await ta.rpc('send_offer',{p_request:hrReq.id,p_freelancer:samId,p_pay:40});chk('Offer goes through once verified',!off3.error,off3.error?.message);
  if(off3.data)createdOffers.push(off3.data);
  const {data:o3}=await sa.from('offers').select('status').eq('id',off3.data).single();chk('Nothing auto-confirms: the offer waits for the technician',o3?.status==='sent',o3?.status);
  const m2=await ta.rpc('staffing_matches',{p_request:a2Req.id});const samM2=(m2.data??[]).find(x=>x.user_id===samId);
  chk('Same-day booking shows as a conflict on the other position',!!samM2?.conflict&&samM2.score<samM.score,samM2?.conflict);
  await lp.goto(url);const lrow2=lp.locator('[data-testid=staffing-row]',{hasText:TAG+' Ballroom'});await lrow2.locator('[data-testid=matches] summary').click();
  chk('Conflict flag is visible to the labor company',(await lrow2.locator('[data-testid=match-row]',{hasText:'Sam'}).innerText()).includes('Conflict'));
  // 3. Gig shows requirements to freelancers
  const g=await ta.rpc('publish_gig',{p_request:a2Req.id,p_rate:42,p_notes:TAG});chk('A2 position posted as a gig',!g.error,g.error?.message);
  const jc=await b.newContext();const jp=await login(jc,'tech.jordan@example.com');await jp.goto(B+'/gigs');
  const gcard=jp.locator('[data-testid=open-gig]',{hasText:TAG});
  if(await gcard.count()){await gcard.locator('[data-testid=gig-reqs] summary').click();const gt=await gcard.locator('[data-testid=gig-reqs]').innerText();chk('Freelancers see responsibilities and requirements on the gig',gt.includes(A2.overview)&&gt.includes('Dante')&&gt.includes(TAG+' bring a console laptop'));}
  else chk('Freelancers see responsibilities and requirements on the gig',false,'gig card not found');
  if(g.data)await ta.rpc('close_gig',{p_gig:g.data});
  // 4. Planner sees requirements, not crew
  const pc=await b.newContext();const pp=await login(pc,'planner.avery@example.com');await pp.goto(url);
  const prow=pp.locator('[data-testid=staffing-row]',{hasText:TAG+' Ballroom'});
  if(await prow.count()){chk('Planner sees the position requirements',await prow.locator('[data-testid=staffing-reqs]').count()===1);chk('Planner does not see suggested crew or offers',await pp.locator('[data-testid=match-row]').count()===0&&await pp.locator('[data-testid=offer-row]').count()===0);}
  else chk('Planner can open the show',false,'no staffing row for planner');
  // 5. Mobile + dark render of the form
  const mc2=await b.newContext({viewport:{width:390,height:844},colorScheme:'dark'});const mp=await login(mc2,'production.riley@example.com');await mp.goto(url);
  const w=await mp.evaluate(()=>({doc:document.documentElement.scrollWidth,form:document.querySelector('[data-testid=position-request-form]')?.getBoundingClientRect().width}));
  chk('Form fits a phone screen in dark mode (no sideways scroll)',w.doc<=392&&w.form>0,JSON.stringify(w));
}catch(e){chk('No crash',false,e.message.slice(0,300));}
finally{
  for(const id of createdOffers)await sa.rpc('respond_offer',{p_offer:id,p_accept:false});
  if(certId)await sa.rpc('remove_my_certification',{p_id:certId});
  await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id}],p_preferred:CAM.id});
  await b.close();console.log(`${out.filter(Boolean).length}/${out.length} staffing checks`);
}
