// Home watermark: decorative logo top-right of the content, dark in Light mode, white in Dark, 8% opacity, smaller on phones.
import { chromium, devices } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW;
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
const ov=(a,c)=>!(a.right<=c.left||c.right<=a.left||a.bottom<=c.top||c.bottom<=a.top);
try{
for(const theme of ['light','dark'])for(const dev of ['desktop','phone']){
  const opts=dev==='phone'?{...devices['iPhone 13'],colorScheme:theme}:{viewport:{width:1280,height:900},colorScheme:theme};
  const c=await b.newContext(opts);const p=await c.newPage();const nm=`${theme} ${dev}`;
  await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill('labor.taylor@example.com');await f.locator('input[name=password]').fill(PW);
  await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);await p.goto(B+'/');
  const v=await p.evaluate(()=>{const w=document.querySelector('[data-testid=watermark]');if(!w)return null;const s=getComputedStyle(w);const r=w.getBoundingClientRect();const R=e=>{const x=e.getBoundingClientRect();return {left:x.left,right:x.right,top:x.top,bottom:x.bottom}};
    const words=[...document.querySelectorAll('main h1, main .sub')].map(e=>{const rg=document.createRange();rg.selectNodeContents(e);const x=rg.getBoundingClientRect();return {left:x.left,right:x.right,top:x.top,bottom:x.bottom}});
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);const main=document.querySelector('main').getBoundingClientRect();const hdr=document.querySelector('header.top').getBoundingClientRect();
    return {bg:s.backgroundImage,op:s.opacity,pe:s.pointerEvents,aria:w.getAttribute('aria-hidden'),z:s.zIndex,w:Math.round(r.width),h:Math.round(r.height),box:R(w),words,note:R(document.querySelector('.pilot-note')),hitIsWm:hit===w,rightGap:(()=>{const so=[...document.querySelectorAll('header.top .so, header.top .hamb')].find(e=>e.offsetParent!==null);return so?Math.round(so.getBoundingClientRect().right-r.right):999;})(),underHeader:r.top>=hdr.bottom-1&&r.top<=hdr.bottom+16,brand:!!document.querySelector('.logo')};});
  if(!v){chk(`${nm}: watermark present`,false);await c.close();continue;}
  const want=theme==='dark'?'logo-watermark-white.png':'logo-watermark-dark.png';const url=v.bg.match(/url\("?([^")]+)/)?.[1];
  const img=await p.request.get(url);const ct=img.headers()['content-type'];
  console.log('VALUES '+nm+' '+JSON.stringify({file:url?.split('/').pop(),opacity:v.op,size:`${v.w}x${v.h}`,rightGap:v.rightGap,pointer:v.pe,aria:v.aria}));
  chk(`${nm}: right logo for the theme, loads as a transparent PNG`,url?.endsWith(want)&&img.ok()&&/png/.test(ct),`${url} ${img.status()} ${ct}`);
  chk(`${nm}: 35% opacity`,v.op==='0.35');
  chk(`${nm}: size (${dev==='phone'?'96':'170'}px wide)`,v.w===(dev==='phone'?96:170),`${v.w}x${v.h}`);
  chk(`${nm}: right end, directly under ${dev==='phone'?'the menu button':'Sign out'}`,v.underHeader&&Math.abs(v.rightGap)<=2,JSON.stringify({rightEdgeOffset:v.rightGap}));
  chk(`${nm}: decorative (no clicks, hidden from screen readers)`,v.pe==='none'&&v.aria==='true'&&!v.hitIsWm);
  chk(`${nm}: clear of the greeting text and the note box`,v.words.every(x=>!ov(v.box,x))&&!ov(v.box,v.note),JSON.stringify(v.words));
  chk(`${nm}: header branding still there`,v.brand);
  await c.close();
}
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} watermark checks`);await b.close();process.exit(out.every(Boolean)?0:1);
