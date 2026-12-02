// Phone menu: hamburger opens a right drawer (menu + Sign out); the five shortcuts live in a collapsible bottom bar, not the drawer.
import { chromium, devices } from 'playwright';
const B=process.env.BASE_URL.replace(/\/$/,''), PW=process.env.PILOT_PW, RAD=process.env.RAD||'4px';
const b=await chromium.launch({args:['--no-sandbox']});const out=[];
const chk=(n,ok,d='')=>{out.push(!!ok);console.log((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''))};
async function login(c,email){const p=await c.newPage();await p.goto(B+'/login');await p.click('summary');const f=p.locator('details form');await f.locator('input[name=email]').fill(email);await f.locator('input[name=password]').fill(PW);await Promise.all([p.waitForURL(u=>!u.pathname.startsWith('/login')),f.locator('button').click()]);return p;}
try{
for(const theme of ['light','dark']){
  const c=await b.newContext({...devices['iPhone 13'],colorScheme:theme});const p=await login(c,'labor.taylor@example.com');
  await p.goto(B+'/');const hamb=p.locator('[data-testid=hamb]');const dr=p.locator('[data-testid=drawer]');
  chk(`${theme}: hamburger shows on phone, drawer starts closed`,await hamb.isVisible()&&!(await dr.isVisible()));
  await hamb.click();await p.waitForTimeout(350);chk(`${theme}: hamburger opens the drawer`,await dr.isVisible()&&await hamb.getAttribute('aria-expanded')==='true');
  const kids=await dr.locator('.dr-nav > *').evaluateAll(es=>es.map(e=>e.textContent.trim()));
  chk(`${theme}: Notifications then Home lead the drawer`,kids[0]==='Notifications'&&kids[1]==='Home',kids.join(' | '));
  chk(`${theme}: shortcuts are not in the drawer`,['Bulletin','Tasks','Classes','Gigs','Jobs'].every(x=>!kids.includes(x)),kids.join(' | '));
  chk(`${theme}: rest of the menu is in the drawer`,['Crew Roster','Billing','Profile','Plans & Billing','Settings'].every(x=>kids.includes(x)));
  chk(`${theme}: current page is highlighted`,await dr.locator('a.on',{hasText:'Home'}).count()===1);
  const so=dr.locator('[data-testid=drawer-signout]');chk(`${theme}: Sign out is in the drawer`,await so.isVisible());
  const r=await p.evaluate(()=>{const R=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).borderTopLeftRadius:'missing'};return {hamb:R('[data-testid=hamb]'),signOut:R('[data-testid=drawer-signout]'),close:R('[data-testid=drawer-close]'),home:R('[data-testid=drawer] a.on'),bar:R('[data-testid=tm-bar]'),barItem:R('[data-testid=tm-row] a')};});
  console.log('VALUES '+theme+' '+JSON.stringify(r));
  chk(`${theme}: corners at ${RAD}`,[r.hamb,r.signOut,r.close,r.home,r.bar,r.barItem].every(x=>x===RAD),JSON.stringify(r));
  await p.keyboard.press('Escape');await p.waitForTimeout(350);chk(`${theme}: Escape closes it`,!(await dr.isVisible()));
  const bar=p.locator('[data-testid=tm-bar]'),row=p.locator('[data-testid=tm-row]');
  chk(`${theme}: bottom bar shows collapsed`,await bar.isVisible()&&!(await row.isVisible())&&/Shortcuts/i.test(await bar.innerText()),await bar.innerText());
  await bar.click();const bl=(await row.locator('a').allInnerTexts()).map(t=>t.trim());
  chk(`${theme}: bar expands to the five shortcuts`,await row.isVisible()&&JSON.stringify(bl)===JSON.stringify(['Bulletin','Tasks','Classes','Gigs','Jobs']),bl.join(', '));
  await hamb.click();await p.waitForTimeout(350);chk(`${theme}: opening the drawer collapses the bar`,await dr.isVisible()&&!(await row.isVisible()));
  await p.keyboard.press('Escape');await p.waitForTimeout(350);
  await bar.click();await row.locator('a',{hasText:'Tasks'}).click();await p.waitForURL(u=>u.pathname==='/tasks');await p.waitForTimeout(400);
  chk(`${theme}: picking a shortcut navigates, collapses the bar and highlights it`,!(await row.isVisible())&&await row.locator('a.on',{hasText:'Tasks'}).count()===1);
  const covered=await p.evaluate(()=>{const m=document.querySelector('main');return parseFloat(getComputedStyle(m).paddingBottom);});chk(`${theme}: page leaves room for the bar`,covered>=90,String(covered));
  await hamb.click();await p.waitForTimeout(350);await p.mouse.click(10,400);await p.waitForTimeout(350);chk(`${theme}: tapping outside closes it`,!(await dr.isVisible()));
  await c.close();
}
const d=await b.newContext({viewport:{width:1280,height:900}});const dp=await login(d,'tech.jordan@example.com');
chk('Desktop keeps the sidebar and hides the hamburger and bar',!(await dp.locator('[data-testid=hamb]').isVisible())&&!(await dp.locator('[data-testid=tm-bar]').isVisible())&&await dp.locator('aside.side').isVisible());
const pc=await b.newContext({...devices['iPhone 13']});const pp=await login(pc,'tech.jordan@example.com');await pp.click('[data-testid=hamb]');await pp.waitForTimeout(350);
chk('Freelancer gets a Technician Menu bar and Invoices in the drawer',/Technician Menu/i.test(await pp.locator('[data-testid=tm-bar]').innerText())&&await pp.locator('[data-testid=tm-row] a').count()===5&&await pp.locator('[data-testid=drawer] a',{hasText:'Invoices'}).count()===1);
await Promise.all([pp.waitForURL(u=>u.pathname.startsWith('/login')),pp.click('[data-testid=drawer-signout]')]);chk('Sign out from the drawer works',pp.url().includes('/login'));
}catch(e){chk('No crash',false,String(e).slice(0,400));}
console.log(`${out.filter(Boolean).length}/${out.length} drawer checks`);await b.close();process.exit(out.every(Boolean)?0:1);
