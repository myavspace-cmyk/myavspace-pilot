// Every visible button, avatar and image uses 2px corners, on desktop and phone.
import { chromium } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, RAD=process.env.RAD||'6px';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
try{
for(const theme of ['light','dark'])for(const [dev,vp] of [['desktop',{width:1280,height:900}],['phone',{width:390,height:844}]]){
  const nm=theme+' '+dev;const c=await b.newContext({viewport:vp,colorScheme:theme});const p=await c.newPage();
  await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill('labor.taylor@example.com');await f.locator('input[name=password]').fill(PW);
  await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);
  for(const path of ['/','/tasks','/crew','/schedule','/plans']){await p.goto(B+path);
    const r=await p.evaluate(()=>[...document.querySelectorAll('button,.btn,.av,img,.seg a,.nav a,a.box')].filter(e=>e.offsetParent!==null).map(e=>(e.className||e.tagName)+':'+getComputedStyle(e).borderTopLeftRadius));
    const bad=r.filter(x=>!x.endsWith(':'+RAD));chk(`${nm} ${path}: ${r.length} buttons/images`,bad.length===0,bad.slice(0,5).join(', '));}
  {await p.goto(B+'/');const v=await p.evaluate(()=>{const R=e=>e?getComputedStyle(e).borderTopLeftRadius:'missing';const vis=sel=>[...document.querySelectorAll(sel)].find(e=>e.offsetParent!==null);
    const nav=vis('nav.nav')?'nav.nav':'nav.mnav';const home=document.querySelector(nav+' a.on');const sc=[...document.querySelectorAll(nav+' a')].find(a=>a.textContent.trim()==='Bulletin');
    const out={signOut:R(vis('button.so')),home:R(home),homeBg:home?getComputedStyle(home).backgroundColor:'',bulletin:R(sc),cards:[...document.querySelectorAll('[data-testid=home-stats] a.box')].map(e=>e.querySelector('span')?.textContent.trim()+'='+R(e))};
    if(nav==='nav.nav')out.outline=R(document.querySelector('nav.nav .nav-grp'));return out;});
    if(v.signOut==='missing'){await p.goto(B+'/settings');v.signOut=await p.evaluate(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.offsetParent!==null&&/Sign out/.test(b.textContent));return e?'(Settings) '+getComputedStyle(e).borderTopLeftRadius:'missing';});}
    console.log('VALUES '+nm+' '+JSON.stringify(v));
    const vals=[v.signOut.replace('(Settings) ',''),v.home,v.bulletin,...(v.outline?[v.outline]:[]),...v.cards.map(x=>x.split('=')[1])];
    chk(`${nm}: Home screen items at ${RAD}`,v.cards.length===3&&vals.every(x=>x===RAD),JSON.stringify(v));}
  await c.close();}
}catch(e){chk('No crash',false,String(e).slice(0,300));}
console.log(`${out.filter(Boolean).length}/${out.length} radius checks`);await b.close();process.exit(out.every(Boolean)?0:1);
