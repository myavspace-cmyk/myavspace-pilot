// Fills the pilot with a fictional scenario at every stage, driven through the real RPCs as each test account.
// Needs the four 'demo' events inserted first (see docs). Safe to run once; re-running stops at the first step already done.
import { createClient } from '@supabase/supabase-js';
const PW=process.env.PILOT_PW, U=process.env.SUPABASE_URL, K=process.env.SUPABASE_KEY;
const as=async e=>{const c=createClient(U,K,{auth:{persistSession:false}});const r=await c.auth.signInWithPassword({email:e,password:PW});if(r.error)throw new Error(e+': '+r.error.message);c.uid=r.data.user.id;return c;};
const ok=async(label,p)=>{const r=await p;if(r.error)throw new Error(label+': '+r.error.message);console.log('ok  '+label);return r.data;};
const [PL,PR,LA,J,S]=await Promise.all(['planner.avery','production.riley','labor.taylor','tech.jordan','tech.sam'].map(x=>as(x+'@example.com')));
const ev=async n=>(await ok('find '+n,PR.from('events').select('id').eq('name',n).single())).id;
const coast=(await ok('labor org',LA.from('memberships').select('org_id').eq('user_id',LA.uid).single())).org_id;
const L=(...a)=>a.map(([label,qty,rate])=>({label,qty,rate}));
const quote=async(e,title,lines,send=true)=>ok('quote '+title,PR.rpc('save_quote',{p_event:e,p_quote:null,p_title:title,p_lines:lines,p_tax:0,p_valid:'2027-01-15',p_notes:'Fictional demo quote',p_send:send}));
const pos=async(e,p,d,call,h)=>ok('position '+p,PR.rpc('create_staffing_request',{p_event:e,p_position:p,p_date:d,p_call:call,p_hours:h,p_headcount:1}));
const reqId=async(e,p)=>(await ok('req '+p,PR.from('staffing_requests').select('id').eq('event_id',e).eq('position',p).single())).id;
const offerTo=async(e,p,who,pay)=>{const r=await reqId(e,p);await ok('route '+p,PR.rpc('route_staffing',{p_request:r,p_labor_org:coast}));return ok('offer '+p,LA.rpc('send_offer',{p_request:r,p_freelancer:who.uid,p_pay:pay}));};

// 1. Riverside Tech Expo: quote waiting for the planner.
const e1=await ev('Riverside Tech Expo');
await quote(e1,'AV package',L(['Main stage audio and lighting',2,4200],['LED wall, 12x7',2,3800],['Crew (A1, V1, L1)',2,2100]));
await pos(e1,'A1 Audio Engineer','2027-01-20','07:00',11);

// 2. Maple Leaf Awards Night: approved; one spot to route, one waiting for an offer, one posted as a gig with an applicant.
const e2=await ev('Maple Leaf Awards Night');
const q2=await quote(e2,'Awards show AV',L(['Audio, lighting and two screens',1,9800],['Stage and pipe-and-drape',1,2400]));
await ok('approve awards quote',PL.rpc('approve_quote',{p_quote:q2}));
await pos(e2,'L1 Lighting Director','2027-01-28','12:00',10);
await pos(e2,'V1 Video Engineer','2027-01-28','12:00',10);
await pos(e2,'Stagehand','2027-01-28','08:00',8);
const v1=await reqId(e2,'V1 Video Engineer');await ok('route V1',PR.rpc('route_staffing',{p_request:v1,p_labor_org:coast}));
const sh=await reqId(e2,'Stagehand');await ok('route stagehand',PR.rpc('route_staffing',{p_request:sh,p_labor_org:coast}));
const gig=await ok('post gig',LA.rpc('publish_gig',{p_request:sh,p_rate:32,p_notes:'Load-in and strike. Bring gloves.'}));
await ok('Sam applies',S.rpc('apply_gig',{p_gig:gig,p_note:'Available all day, have my own tools'}));

// 3. Harborview Leadership Retreat (tomorrow): crew confirmed, lead set, call change pending, change request and deposit invoice out.
const e3=await ev('Harborview Leadership Retreat');
const q3=await quote(e3,'Retreat AV',L(['Ballroom audio and projection',1,6400],['Breakout room kits',3,650]));
await ok('approve retreat quote',PL.rpc('approve_quote',{p_quote:q3}));
await pos(e3,'A1 Audio Engineer','2026-12-02','07:00',10);await pos(e3,'V1 Video Engineer','2026-12-02','07:30',9.5);
const o3a=await offerTo(e3,'A1 Audio Engineer',J,58);const o3b=await offerTo(e3,'V1 Video Engineer',S,52);
await ok('Jordan confirms',J.rpc('respond_offer',{p_offer:o3a,p_accept:true}));await ok('Sam confirms',S.rpc('respond_offer',{p_offer:o3b,p_accept:true}));
await ok('lead = Jordan',LA.rpc('assign_lead',{p_event:e3,p_date:'2026-12-02',p_scope:coast,p_user:J.uid}));
await ok('call change for Sam',LA.rpc('change_call',{p_offer:o3b,p_call:'06:30',p_hours:10,p_location:'Ballroom A',p_reason:'Client moved doors earlier'}));
const ch=await ok('planner asks for a change',PL.rpc('request_change',{p_event:e3,p_title:'Add a livestream',p_details:'Stream the keynote to remote staff, about 200 viewers.'}));
await ok('production prices it',PR.rpc('propose_change',{p_change:ch,p_lines:L(['Streaming encoder and operator',1,1850],['Extra camera',1,900]),p_tax:0,p_crew_need:'1 streaming tech',p_impact:'Adds one crew member',p_note:''}));
await ok('deposit invoice',PR.rpc('save_invoice',{p_event:e3,p_invoice:null,p_kind:'deposit',p_lines:L(['50% deposit',1,4175]),p_tax:0,p_due:'2026-12-01',p_notes:'Fictional demo invoice',p_send:true}));

// 4. Fall Client Mixer (last week): Jordan's hours waiting for review, Sam's hours not entered, final invoice paid.
const e4=await ev('Fall Client Mixer');
const q4=await quote(e4,'Mixer AV',L(['Background music and two mics',1,1900],['Uplighting',1,1100]));
await ok('approve mixer quote',PL.rpc('approve_quote',{p_quote:q4}));
await pos(e4,'A1 Audio Engineer','2026-11-28','16:00',6);await pos(e4,'L1 Lighting Director','2026-11-28','15:00',7);
const o4a=await offerTo(e4,'A1 Audio Engineer',J,55);const o4b=await offerTo(e4,'L1 Lighting Director',S,50);
await ok('Jordan confirms',J.rpc('respond_offer',{p_offer:o4a,p_accept:true}));await ok('Sam confirms',S.rpc('respond_offer',{p_offer:o4b,p_accept:true}));
await ok('Jordan submits hours',J.rpc('submit_hours',{p_offer:o4a,p_in:'16:00',p_out:'22:30',p_break:30,p_note:'Stayed for strike'}));
const inv=await ok('final invoice',PR.rpc('save_invoice',{p_event:e4,p_invoice:null,p_kind:'final',p_lines:L(['Mixer AV',1,3000]),p_tax:0,p_due:'2026-12-10',p_notes:'Fictional demo invoice',p_send:true}));
await ok('mark paid',PR.rpc('set_invoice_status',{p_invoice:inv,p_status:'paid',p_note:'Check #1042 (fictional)'}));

// 5. Find AV Services: an open request waiting on Brightline.
const nl=(await ok('northlight',PL.from('orgs').select('id').eq('name','Northlight Productions').single())).id;
const bl=(await ok('brightline',PL.from('orgs').select('id').eq('name','Brightline Productions').single())).id;
await ok('brief',PL.rpc('create_brief',{p_title:'Spring Sales Kickoff',p_venue:'Navy Pier Grand Ballroom',p_city:'Chicago, IL',p_start:'2027-03-04',p_end:'2027-03-05',p_headcount:450,
  p_needs:['Full AV production','Projection and LED walls','Livestreaming and hybrid events'],p_deadline:'2026-12-15',p_orgs:[bl,nl],p_note:'General session plus four breakouts. Keynote is streamed.'}));

// 6. Freelancers open to Find freelancers.
await ok('Jordan findable',J.rpc('set_discoverable',{p_on:true}));await ok('Sam findable',S.rpc('set_discoverable',{p_on:true}));
console.log('Demo scenario ready.');
