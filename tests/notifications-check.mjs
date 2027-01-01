// Notifications: menu item always visible (sidebar + phone drawer), view lists the account's own notices and matches the dashboard,
// empty state reads "No notifications yet.", Action Required sits at the bottom and is counted independently.
import { chromium, devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
async function db(email){const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_KEY,{auth:{persistSession:false}});const {data:{user}}=await sb.auth.signInWithPassword({email,password:PW});
  const {data:rows}=await sb.from('notifications').select('id,user_id,read_at').order('created_at',{ascending:false}).limit(100);const {data:acts}=await sb.rpc('action_items');
  return {uid:user.id,total:rows.length,unread:rows.filter(r=>!r.read_at).length,foreign:rows.filter(r=>r.user_id!==user.id).length,acts:(acts??[]).length};}
try{
for(const [email,label] of [['labor.taylor@example.com','Taylor (Labor Provider)'],['outsider.casey@example.com','Casey (no notices)']]){
  const rec=await db(email);console.log('RECORDS '+label+' '+JSON.stringify(rec));
  chk(`${label}: records belong only to this account`,rec.foreign===0);
  const c=await b.newContext({viewport:{width:1280,height:900}});const p=await login(c,email);await p.goto(B+'/');
  chk(`${label}: Notifications on the dashboard, not in the desktop sidebar`,await p.locator('[data-testid=dashboard-notifications]').isVisible()&&await p.locator('aside.side nav.nav a[href="/notifications"]').count()===0);
  const all=p.locator('a[href="/notifications"]',{hasText:/^(See all|All) \d+$/});
  const dashActs=await all.count()?parseInt((await all.first().innerText()).replace(/\D/g,''),10):await p.locator('[data-testid=home-action]').count();
  const chip=p.locator('[data-testid=dn-unread]');const dashUnread=await chip.count()?parseInt(await chip.innerText(),10):0;
  await p.goto(B+'/notifications');
  const rows=await p.locator('[data-testid=notification]').count();const unreadRows=await p.locator('[data-testid=notification][data-unread="1"]').count();
  const empty=await p.locator('[data-testid=notif-empty]').count()?(await p.locator('[data-testid=notif-empty]').innerText()).trim():null;
  const actRows=await p.locator('[data-testid=action-item]').count();const actEmpty=await p.locator('[data-testid=action-required] .empty').count();
  console.log('VALUES '+label+' '+JSON.stringify({dashUnread,dashActs,rows,unreadRows,empty,actRows}));
  chk(`${label}: view lists every notice on record (${rec.total})`,rows===rec.total,`${rows} shown`);
  chk(`${label}: unread in the view matches the dashboard (${dashUnread}) and the records (${rec.unread})`,unreadRows===dashUnread&&dashUnread===rec.unread,`${unreadRows} unread shown`);
  chk(`${label}: empty state only when there are none`,rec.total===0?empty==='No notifications yet.':empty===null,String(empty));
  const order=await p.evaluate(()=>{const m=document.querySelector('main');const secs=[...m.querySelectorAll('section.box')];return {last:secs.at(-1)?.dataset.testid,list:secs.findIndex(s=>s.dataset.testid==='notif-list'),act:secs.findIndex(s=>s.dataset.testid==='action-required')};});
  chk(`${label}: Action Required is the last section, below the list`,order.last==='action-required'&&order.act>order.list&&order.list>=0,JSON.stringify(order));
  chk(`${label}: Action Required counted on its own (${rec.acts}, dashboard ${dashActs})`,actRows===rec.acts&&dashActs===rec.acts&&(rec.acts===0?actEmpty===1:true),`${actRows} shown`);
  await c.close();
  const pc=await b.newContext({...devices['iPhone 13']});const pp=await login(pc,email);await pp.click('[data-testid=hamb]');await pp.waitForTimeout(350);
  chk(`${label}: Notifications not in the phone menu`,await pp.locator('[data-testid=drawer] a[href="/notifications"]').count()===0);
  await pc.close();
}
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} notifications checks`);await b.close();process.exit(out.every(Boolean)?0:1);
