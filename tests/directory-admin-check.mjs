// Master AV Position Directory step 5: admin management page (MyAVSpace admins only). Uses clearly named QA records
// ("QA Test Department", "QA ..." positions) that are left inactive, so they never show in pickers. Needs ADMIN_EMAIL.
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, ADMIN=process.env.ADMIN_EMAIL;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url().replace(/\+/g,' '));};
const D='QA Test Department';
const ad=await api(ADMIN), ta=await api('labor.taylor@example.com'), sa=await api('tech.sam@example.com');
try{
  // 1. Access
  const tc=await b.newContext();const tp=await login(tc,'labor.taylor@example.com');await tp.goto(B+'/admin/directory');
  chk('Non-admins are refused the page',await tp.locator('[data-testid=dir-denied]').isVisible()&&await tp.locator('a[href="/admin/directory"]').count()===0);
  const tr=await tp.request.get(B+'/admin/directory/export');chk('Non-admins cannot export',tr.status()===403,String(tr.status()));
  const {data:anyPos}=await sa.from('av_positions').select('id').limit(1).single();
  const w1=await ta.rpc('admin_set_position_active',{p_id:anyPos.id,p_active:false});const w2=await ta.rpc('admin_save_department',{p_id:null,p_name:'Hack',p_active:true});
  chk('Backend refuses directory changes from non-admins',!!w1.error&&!!w2.error);
  const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,ADMIN);
  chk('Admin sees Position Directory in the menu',await p.locator('.side a[href="/admin/directory"]').count()===1);
  await p.goto(B+'/admin/directory');
  const num=async t=>Number((await p.locator(`[data-testid=${t}] b`).innerText()).trim());
  const {count:posCount}=await ad.from('av_positions').select('*',{count:'exact',head:true});const {count:qualCount}=await ad.from('av_positions').select('*',{count:'exact',head:true}).eq('qualification_required',true);
  chk('Totals match the database',await num('dir-total-pos')===posCount&&await num('dir-total-qual')===qualCount&&await num('dir-total-depts')>=14,`${posCount} positions, ${qualCount} need certs`);
  // 2. Search and filters
  await p.goto(B+'/admin/directory?q=stage+hand');chk('Search finds a position by alias (Stage Hand -> SH)',await p.locator('[data-testid=dir-row][data-acronym=SH]').count()>=1);
  await p.goto(B+'/admin/directory?flag=qual');chk('Filter: positions that need a verified certification',await p.locator('[data-testid=dir-row]').count()===qualCount);
  const {data:audio}=await ad.from('av_departments').select('id').eq('name','Audio').single();
  await p.goto(B+'/admin/directory?dept='+audio.id);chk('Filter by department',(await p.locator('[data-testid=dir-section]').evaluateAll(e=>e.map(x=>x.dataset.dept))).join()==='Audio');
  // 3. Departments: add (or confirm duplicate guard), rename and restore, reorder
  let {data:qd}=await ad.from('av_departments').select('id,active').eq('name',D).maybeSingle();
  await p.goto(B+'/admin/directory?tab=departments');await p.fill('[data-testid=dir-dept-new]',D);
  let u=await submit(p,p.locator('[data-testid=dir-dept-add] button'));
  if(!qd){chk('Admin adds a department',/Department added/.test(u),u.split('?')[1]);({data:qd}=await ad.from('av_departments').select('id,active').eq('name',D).single());}
  else chk('Adding a department name that exists is refused',/already exists/.test(u),u.split('?')[1]);
  const drow=()=>p.locator('[data-testid=dir-dept-row]',{has:p.locator(`input[value="${D}"]`)});
  await drow().locator('input[type=checkbox]').check();u=await submit(p,drow().locator('[data-testid=dir-dept-save]'));
  await p.goto(B+'/admin/directory?tab=departments');{const row=drow();await row.locator('[data-testid=dir-dept-name]').fill(D+' Renamed');u=await submit(p,row.locator('[data-testid=dir-dept-save]'));}
  let {data:qd2}=await ad.from('av_departments').select('name,display_order').eq('id',qd.id).single();
  chk('Admin renames a department (same record)',qd2.name===D+' Renamed',qd2.name);
  await ad.rpc('admin_save_department',{p_id:qd.id,p_name:D,p_active:true});
  await p.goto(B+'/admin/directory?tab=departments');const before=qd2.display_order;
  await submit(p,drow().locator('[data-testid=dir-dept-up]'));let {data:qd3}=await ad.from('av_departments').select('display_order').eq('id',qd.id).single();
  await p.goto(B+'/admin/directory?tab=departments');await submit(p,drow().locator('[data-testid=dir-dept-down]'));let {data:qd4}=await ad.from('av_departments').select('display_order').eq('id',qd.id).single();
  chk('Admin reorders departments (up, then back down)',qd3.display_order<before&&qd4.display_order===before,`${before} -> ${qd3.display_order} -> ${qd4.display_order}`);
  // 4. Add, edit, deactivate a position
  const T='QA Directory Test Position';let {data:qp}=await ad.from('av_positions').select('id,import_key').eq('title',T).maybeSingle();
  await p.goto(B+'/admin/directory?dept='+qd.id);await p.click('[data-testid=dir-add] summary');const af=p.locator('[data-testid=dir-add-form]');
  await af.locator('[data-testid=dir-f-dept]').selectOption(qd.id);await af.locator('[data-testid=dir-f-acronym]').fill('QA-T');await af.locator('[data-testid=dir-f-title]').fill(T);
  await af.locator('[data-testid=dir-f-overview]').fill('Fictional position used by automated checks.');await af.locator('[data-testid=dir-f-aliases]').fill('QA Alias One, QA Alias Two');
  u=await submit(p,af.locator('[data-testid=dir-f-save]'));
  if(!qp){chk('Admin adds a position',/Position added/.test(u),u.split('?')[1]);({data:qp}=await ad.from('av_positions').select('id,import_key').eq('title',T).single());}
  else chk('Adding a position that exists in the department is refused',/already exists/.test(u),u.split('?')[1]);
  await p.goto(B+'/admin/directory?q=qa+alias+one');const qrow=p.locator('[data-testid=dir-row]',{hasText:T});
  chk('New position is searchable by its alias',await qrow.count()===1);
  await qrow.locator('[data-testid=dir-edit]').click();const ef=qrow.locator('[data-testid=dir-edit-form]');
  await ef.locator('[data-testid=dir-f-overview]').fill('Fictional position used by automated checks. Edited.');await ef.locator('[data-testid=dir-f-aliases]').fill('QA Alias One, QA Alias Two, QA Alias Edited');
  await ef.locator('[data-testid=dir-f-active]').check();u=await submit(p,ef.locator('[data-testid=dir-f-save]'));
  const {data:qpe}=await ad.from('av_positions').select('id,import_key,overview,aliases,active').eq('id',qp.id).single();
  chk('Admin edits responsibilities and aliases; id and import key stay the same',/Position saved/.test(u)&&qpe.overview.endsWith('Edited.')&&qpe.aliases.includes('QA Alias Edited')&&qpe.import_key===qp.import_key&&qpe.active);
  // Visible to technicians while active, hidden when inactive
  await p.goto(B+'/admin/directory?q=qa+directory');u=await submit(p,p.locator('[data-testid=dir-row]',{hasText:T}).locator('[data-testid=dir-toggle]'));
  const {data:qpi}=await ad.from('av_positions').select('active').eq('id',qp.id).single();
  chk('Admin deactivates a position (kept, not deleted)',qpi.active===false&&/deactivated/.test(u)&&await p.locator('[data-testid=dir-row]',{hasText:T}).locator('[data-testid=dir-inactive]').count()===1);
  const sc=await b.newContext();const sp=await login(sc,'tech.sam@example.com');await sp.goto(B+'/profile');await sp.fill('[data-testid=pp-search]','QA Directory');
  chk('Inactive positions are hidden from the technician picker',await sp.locator('[data-testid=pp-row]').count()===0);
  // 5. Reorder positions inside Audio
  const {data:aud}=await ad.from('av_positions').select('id,display_order,title').eq('department_id',audio.id).order('display_order').limit(2);
  await p.goto(B+'/admin/directory?dept='+audio.id);await submit(p,p.locator('[data-testid=dir-row]',{hasText:aud[1].title}).first().locator('[data-testid=dir-up]'));
  const {data:aud2}=await ad.from('av_positions').select('id').eq('department_id',audio.id).order('display_order').limit(2);
  await p.goto(B+'/admin/directory?dept='+audio.id);await submit(p,p.locator('[data-testid=dir-row]',{hasText:aud[1].title}).first().locator('[data-testid=dir-down]'));
  const {data:aud3}=await ad.from('av_positions').select('id').eq('department_id',audio.id).order('display_order').limit(2);
  chk('Admin reorders positions (up, then back)',aud2[0].id===aud[1].id&&aud3[0].id===aud[0].id);
  // 6. Import (twice: idempotent) and duplicate review
  const csv=`department,acronym,title,responsibility,aliases,qualification_note\n${D},QA-D1,QA Duplicate Check,"Fictional, for the review queue check.",QA Dup One;QA Dup Uno,\n${D},QA-D2,QA Duplicate Check,Fictional twin for the review queue check.,,`;
  await p.goto(B+'/admin/directory?tab=import');await p.fill('[data-testid=dir-import-text]',csv);u=await submit(p,p.locator('[data-testid=dir-import-go]'));
  chk('CSV import runs and reports counts',/Imported 2 rows/.test(u),u.split('msg=')[1]);
  await p.goto(B+'/admin/directory?tab=import');await p.fill('[data-testid=dir-import-text]',csv);u=await submit(p,p.locator('[data-testid=dir-import-go]'));
  chk('Importing the same CSV again adds nothing (idempotent)',/0 new, 2 updated/.test(u),u.split('msg=')[1]);
  const {data:dups}=await ad.from('av_positions').select('id,acronym,review_flag,review_resolved,aliases').eq('title','QA Duplicate Check');
  chk('Imported aliases are kept, quoted commas parsed',dups.find(x=>x.acronym==='QA-D1')?.aliases.includes('QA Dup Uno'));
  chk('Same-title positions are flagged for review, not removed',dups.length===2&&dups.every(x=>x.review_flag));
  await p.goto(B+'/admin/directory?tab=review');const rr=p.locator('[data-testid=dir-review-row][data-acronym="QA-D2"]');
  if(await rr.count()){await rr.locator('[data-testid=dir-review-note]').fill('Kept both: automated check');u=await submit(p,rr.locator('[data-testid=dir-resolve]'));
    const {data:d2}=await ad.from('av_positions').select('review_resolved,review_note').eq('acronym','QA-D2').single();chk('Admin resolves a review item with a note',d2.review_resolved&&/Kept both/.test(d2.review_note));}
  else {const {data:d2}=await ad.from('av_positions').select('review_resolved').eq('acronym','QA-D2').single();chk('Admin resolves a review item with a note',d2.review_resolved,'already resolved by an earlier run');}
  // 7. Export
  const ex=await p.request.get(B+'/admin/directory/export');const body=await ex.text();
  const {count:nowCount}=await ad.from('av_positions').select('*',{count:'exact',head:true});const lines=body.replace(/^\uFEFF/,'').trim().split(/\r?\n/).length;
  chk('Export downloads a CSV with every position',ex.status()===200&&/text\/csv/.test(ex.headers()['content-type'])&&body.includes('Audio,A2,Audio Technician')&&lines===nowCount+1,`${ex.status()} ${lines-1} rows / ${nowCount}`);
  // 8. Jobs can link a directory position
  const jc=await b.newContext();const jp=await login(jc,'labor.taylor@example.com');await jp.goto(B+'/jobs');await jp.click('[data-testid=new-job]');
  const jt='QA Job '+Date.now().toString().slice(-6);await jp.fill('[data-testid=job-title]',jt);const {data:a2}=await sa.from('av_positions').select('id').eq('acronym','A2').eq('title','Audio Technician').single();
  await jp.selectOption('[data-testid=job-position]',a2.id);u=await submit(jp,jp.locator('[data-testid=job-save]'));
  const jcard=jp.locator('[data-testid=job]',{hasText:jt});chk('A job can be linked to a directory position and shows its responsibilities',/posted/.test(u)&&(await jcard.locator('[data-testid=job-dir-position]').innerText()).includes('A2 — Audio Technician'));
  if(await jcard.locator('[data-testid=close-job]').count())await submit(jp,jcard.locator('[data-testid=close-job]'));
  // 9. Phone layout
  const mc=await b.newContext({viewport:{width:390,height:844},colorScheme:'dark'});const mp=await login(mc,ADMIN);await mp.goto(B+'/admin/directory?dept='+audio.id);
  chk('Admin page fits a phone in dark mode',await mp.evaluate(()=>document.documentElement.scrollWidth<=392));
}catch(e){chk('No crash',false,e.message.slice(0,300));}
finally{
  // Leave QA records inactive so they never appear in pickers.
  for(const t of ['QA Directory Test Position','QA Duplicate Check']){const {data}=await ad.from('av_positions').select('id').eq('title',t);for(const r of data??[])await ad.rpc('admin_set_position_active',{p_id:r.id,p_active:false});}
  const {data:qd}=await ad.from('av_departments').select('id').eq('name',D).maybeSingle();if(qd)await ad.rpc('admin_save_department',{p_id:qd.id,p_name:D,p_active:false});
  await b.close();console.log(`${out.filter(Boolean).length}/${out.length} directory admin checks`);
}
