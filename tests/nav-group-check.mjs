// Sidebar group: Bulletin, Tasks, Classes, Gigs, Jobs in one outline, Home above it, in light and dark mode.
import { chromium } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, OUT=process.env.OUT||'.';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
try{
for(const theme of ['light','dark']){
  const c=await b.newContext({viewport:{width:1280,height:1000},colorScheme:theme});const p=await c.newPage();
  await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill('tech.jordan@example.com');await f.locator('input[name=password]').fill(PW);
  await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);
  await p.goto(B+'/tasks');
  const g=p.locator('nav.nav [data-testid=nav-grp]');
  const labels=(await g.locator('a').allInnerTexts()).map(t=>t.trim());
  chk(`${theme}: group holds the five items`,JSON.stringify(labels)===JSON.stringify(['Bulletin','Tasks','Classes','Gigs','Jobs']),labels.join(', '));
  const before=await p.locator('nav.nav > *').evaluateAll(es=>{const i=es.findIndex(e=>e.matches('[data-testid=nav-grp]'));return es[i-1]?.textContent?.trim();});
  chk(`${theme}: Home sits right above, outside the group`,before==='Home',before);
  const st=await g.evaluate(e=>{const s=getComputedStyle(e);return {w:s.borderTopWidth,c:s.borderTopColor,r:s.borderTopLeftRadius,bg:getComputedStyle(e.closest('.side')).backgroundColor};});
  chk(`${theme}: thin rounded outline`,st.w==='1px'&&st.r===(process.env.RAD||'6px'),JSON.stringify(st));
  chk(`${theme}: active item keeps its highlight`,await g.locator('a.on',{hasText:'Tasks'}).count()===1);
  await p.locator('aside.side').screenshot({path:`${OUT}/sidebar-${theme}.png`});
  await c.close();
}
}catch(e){chk('No crash',false,String(e).slice(0,300));}
console.log(`${out.filter(Boolean).length}/${out.length} nav group checks`);await b.close();process.exit(out.every(Boolean)?0:1);
