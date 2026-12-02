// Master AV Position Directory, steps 1-2: imported directory, profile picker (search, filters, multi-select, one preferred),
// preferred position under the name, skills, certifications (self-reported until a reviewer verifies). Restores Sam afterwards.
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, RAD=process.env.RAD||'6px';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
async function api(email){const c=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:PW});return c;}
const submit=async(p,loc)=>{const before=p.url();await Promise.all([p.waitForURL(u=>u.href!==before&&/[?&](msg|err)=/.test(u.search)),loc.click()]);return decodeURIComponent(p.url());};
const row=(p,acr,title)=>p.locator(`[data-testid=pp-row][data-acronym="${acr}"]${title?`[data-title="${title}"]`:''}`);
try{
// 1. Directory contents
const sa=await api('tech.sam@example.com');
const {data:depts0}=await sa.from('av_departments').select('id,name').order('display_order');const {data:pos0}=await sa.from('av_positions').select('id,acronym,title,overview,aliases,department_id,review_flag,import_key');
// QA records made by the directory admin test are named 'QA ...' and kept inactive; leave them out of the supplied-list counts.
const depts=depts0.filter(d=>!d.name.startsWith('QA ')), pos=pos0.filter(x=>!x.title.startsWith('QA '));
chk('All 14 departments are available',depts.length===14,depts.map(d=>d.name).join(', '));
chk('All 257 supplied positions are imported',pos.length===257,String(pos.length));
chk('Every position has its responsibility overview',pos.every(x=>x.overview&&x.overview.length>5));
chk('Ids are unique; duplicate acronyms are kept (3 TDs, 2 SEs)',new Set(pos.map(x=>x.id)).size===257&&pos.filter(x=>x.acronym==='TD').length===3&&pos.filter(x=>x.acronym==='SE').length===2);
chk('Overlapping positions are flagged for review, not removed',pos.filter(x=>x.review_flag).length>=10&&pos.some(x=>x.acronym==='Audio Assist'&&x.review_flag),String(pos.filter(x=>x.review_flag).length)+' flagged');
const A2=pos.find(x=>x.acronym==='A2'), GAV=pos.find(x=>x.acronym==='GAV'), BO=pos.find(x=>x.acronym==='BO'), CAM=pos.find(x=>x.acronym==='CAM');
await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id}],p_preferred:CAM.id}); // start from Sam's known state
const ins=await sa.from('user_positions').insert({user_id:(await sa.auth.getUser()).data.user.id,position_id:A2.id,is_preferred:true});chk('Direct table writes are refused',!!ins.error,ins.error?.message);
const dirw=await sa.from('av_positions').update({title:'Hacked'}).eq('id',A2.id).select();chk('Non-admins cannot change the master directory',(dirw.data??[]).length===0);

for(const theme of ['light','dark']){
  const c=await b.newContext({viewport:{width:1280,height:900},colorScheme:theme});const p=await login(c,'tech.sam@example.com');
  await p.goto(B+'/profile');const pk=p.locator('[data-testid=positions-picker]');
  chk(`${theme}: picker shows on a freelancer profile with the current positions`,await pk.isVisible()&&(theme==='light'?/^1 position selected/:/^\d+ positions? selected/).test(await p.locator('[data-testid=pp-count]').innerText()));
  chk(`${theme}: departments start collapsed (no giant list)`,await p.locator('[data-testid=pp-row]').count()===0&&await p.locator('[data-testid=pp-section]').count()===14);
  const r=await p.evaluate(()=>({chip:getComputedStyle(document.querySelector('.pp-chip')).borderTopLeftRadius,dept:getComputedStyle(document.querySelector('.pp-dept')).borderTopLeftRadius,save:getComputedStyle(document.querySelector('[data-testid=pp-save]')).borderTopLeftRadius,ink:getComputedStyle(document.querySelector('.pp-dh b')).color,bg:getComputedStyle(document.querySelector('.pp-dh')).backgroundColor}));
  chk(`${theme}: new rounded elements use the shared ${RAD} radius`,r.chip===RAD&&r.dept===RAD&&r.save===RAD,JSON.stringify(r));
  if(theme==='light'){
    await p.fill('[data-testid=pp-search]','A2');chk('Search by acronym (A2)',await row(p,'A2').count()===1&&await row(p,'A2').locator('[data-testid=pp-overview]').innerText()===A2.overview);
    await p.fill('[data-testid=pp-search]','projectionist');chk('Search by title (Projectionist)',await row(p,'PROJ').count()===1);
    await p.fill('[data-testid=pp-search]','Stage Hand');chk('Search by alias (Stage Hand finds SH)',await row(p,'SH').count()===1);
    await p.fill('[data-testid=pp-search]','');await p.locator('[data-testid=pp-dept]',{hasText:/^Video$/}).click();
    chk('Department filter shows only that department',(await p.locator('[data-testid=pp-section]').evaluateAll(e=>e.map(x=>x.dataset.dept))).join()==='Video'&&await p.locator('[data-testid=pp-row]').count()===29);
    await p.locator('[data-testid=pp-dept]',{hasText:'All departments'}).click();await p.click('[data-testid=pp-expand]');chk('Expand all opens every department',await p.locator('[data-testid=pp-row]').count()===257);
    await p.click('[data-testid=pp-collapse]');chk('Collapse all closes them',await p.locator('[data-testid=pp-row]').count()===0);
    // Select A2, GAV, BO across departments with levels and years; A2 preferred.
    for(const [acr,lv,yr] of [['A2','advanced','6'],['GAV','advanced','4'],['BO','expert','8']]){await p.fill('[data-testid=pp-search]',acr);const rw=row(p,acr).first();await rw.locator('[data-testid=pp-check]').check();await rw.locator('[data-testid=pp-level]').selectOption(lv);await rw.locator('[data-testid=pp-years]').fill(yr);}
    await p.fill('[data-testid=pp-search]','');chk('Selected counter updates',/4 positions selected/.test(await p.locator('[data-testid=pp-count]').innerText()));
    await p.check('[data-testid=pp-only]');chk('"Selected only" shows just the selected positions',await p.locator('[data-testid=pp-row]').count()===4);await p.uncheck('[data-testid=pp-only]');
    await p.selectOption('[data-testid=pp-preferred]',A2.id);
    const prefOpts=await p.locator('[data-testid=pp-preferred] option').count();chk('Preferred selector offers only selected positions (one choice)',prefOpts===5&&await p.locator('[data-testid=pp-preferred]').evaluate(e=>!e.multiple));
    let u=await submit(p,p.locator('[data-testid=pp-save]'));chk('Saves multiple positions with one preferred',/positions saved/.test(u),u.split('?')[1]);
    chk('Preferred position shows under the name',(await p.locator('[data-testid=who-title]').innerText())==='A2 — Audio Technician');
    const {data:mine}=await sa.from('user_positions').select('position_id,level,years,is_preferred').is('removed_at',null);
    chk('Level and years are stored per position',mine.length===4&&mine.find(m=>m.position_id===BO.id)?.level==='expert'&&Number(mine.find(m=>m.position_id===A2.id)?.years)===6&&mine.filter(m=>m.is_preferred).length===1,JSON.stringify(mine.map(m=>[m.level,m.years,m.is_preferred])));
    // Removing the preferred position requires picking another.
    await p.goto(B+'/profile');await p.fill('[data-testid=pp-search]','A2');await row(p,'A2').locator('[data-testid=pp-check]').uncheck();
    chk('Removing the preferred position asks for a new one and blocks Save',await p.locator('[data-testid=pp-pref-msg]').isVisible()&&await p.locator('[data-testid=pp-save]').isDisabled());
    await p.selectOption('[data-testid=pp-preferred]',BO.id);u=await submit(p,p.locator('[data-testid=pp-save]'));
    chk('Picking another preferred position saves',/positions saved/.test(u)&&(await p.locator('[data-testid=who-title]').innerText())==='BO — Breakout Room Technician');
    const bad=await sa.rpc('save_my_positions',{p_rows:[{position_id:GAV.id}],p_preferred:BO.id});chk('Backend refuses a preferred position that is not selected',!!bad.error,bad.error?.message);
    const none=await sa.rpc('save_my_positions',{p_rows:[{position_id:GAV.id},{position_id:BO.id}],p_preferred:null});chk('Backend refuses positions with no preferred one',!!none.error,none.error?.message);
    // Skills
    await p.goto(B+'/profile#skills');await p.locator('[data-testid=skill][data-name="Dante"]').check();u=await submit(p,p.locator('[data-testid=save-skills]'));
    const {data:sk}=await sa.from('user_skills').select('skill_id,av_skills(name)').is('removed_at',null);chk('Equipment and software specializations save',/Specializations saved/.test(u)&&sk.some(x=>x.av_skills.name==='Dante'),sk.map(x=>x.av_skills.name).join(', '));
    // Certifications: self-reported, then only a reviewer can verify.
    await p.goto(B+'/profile#certs');const cname='QA cert '+Date.now();await p.fill('[data-testid=cert-name]',cname);await p.fill('[data-testid=cert-issuer]','QA Board');await p.fill('[data-testid=cert-expires]','2030-01-01');
    await p.setInputFiles('[data-testid=cert-doc]',{name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%QA\n')});
    u=await submit(p,p.locator('[data-testid=cert-save]'));const cr=p.locator(`[data-testid=cert-row][data-name="${cname}"]`);
    chk('Certification is added as self-reported, with its document',/self-reported/.test(u)&&(await cr.locator('[data-testid=cert-status]').innerText())==='Self-reported'&&/Document on file/.test(await cr.innerText()),u.split('?')[1]);
    const {data:cc}=await sa.from('user_certifications').select('id,document_path').eq('name',cname);const cid=cc[0].id;
    const self=await sa.rpc('review_certification',{p_id:cid,p_status:'verified'});chk('Technicians cannot verify their own certification',!!self.error,self.error?.message);
    const ca=await api('outsider.casey@example.com');const other=await ca.rpc('review_certification',{p_id:cid,p_status:'verified'});chk('An unrelated company admin cannot verify it',!!other.error);
    const cdoc=await ca.storage.from('cert-docs').download(cc[0].document_path);chk('An unrelated company cannot open the document',!!cdoc.error);
    const la=await api('labor.taylor@example.com');const ok=await la.rpc('review_certification',{p_id:cid,p_status:'verified'});
    const ldoc=await la.storage.from('cert-docs').download(cc[0].document_path);chk('Sam\'s labor provider admin (Taylor) can verify it and open the document',!ok.error&&!ldoc.error,ok.error?.message||ldoc.error?.message);
    await p.reload();chk('Profile shows Verified',(await cr.locator('[data-testid=cert-status]').innerText())==='Verified');
    await submit(p,cr.locator('button',{hasText:'Remove'}));
  }
  await c.close();
}
// Phone layout
const m=await b.newContext({...devices['iPhone 13']});const mp=await login(m,'tech.sam@example.com');await mp.goto(B+'/profile');await mp.click('[data-testid=pp-expand]');
const ov=await mp.evaluate(()=>({sw:document.documentElement.scrollWidth,w:innerWidth}));chk('Phone: picker fits the screen with no sideways scrolling',ov.sw<=ov.w+1,JSON.stringify(ov));
await mp.fill('[data-testid=pp-search]','RF');chk('Phone: search and rows work',await row(mp,'RF').isVisible());await m.close();
// Planners don't get the picker.
const pl=await b.newContext({viewport:{width:1280,height:900}});const pp=await login(pl,'planner.avery@example.com');await pp.goto(B+'/profile');chk('Event planners do not get a positions section',await pp.locator('[data-testid=positions-picker]').count()===0);await pl.close();
// Restore Sam: CAM preferred only, original skills.
const r1=await sa.rpc('save_my_positions',{p_rows:[{position_id:CAM.id}],p_preferred:CAM.id});const {data:keep}=await sa.from('av_skills').select('id').in('name',['IMAG','Steadicam']);await sa.rpc('save_my_skills',{p_skills:keep.map(x=>x.id)});
chk('Sam restored to Camera Operator',!r1.error,r1.error?.message);
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} position checks`);await b.close();process.exit(out.every(Boolean)?0:1);
