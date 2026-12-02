# Builds the idempotent seed SQL for the Master AV Position Directory from data/av-master-positions.tsv.
import csv, re, sys, collections
rows = list(csv.DictReader(open('data/av-master-positions.tsv'), delimiter='\t'))
q = lambda s: "'" + s.replace("'", "''") + "'" if s is not None else 'null'
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
depts = list(collections.OrderedDict((r['department'], 1) for r in rows))
by_title = collections.defaultdict(list); by_acr = collections.defaultdict(list)
for r in rows:
    by_title[r['title'].lower()].append(r); by_acr[r['acronym'].lower()].append(r)
# Mandatory qualifications (safety-sensitive) -> certification name
CERT = {
 'ETCP Certified Rigger (Arena)': ('ETCP', True),
 'ETCP Certified Rigger (Theatre)': ('ETCP', True),
 'Rope Access Certification (SPRAT or IRATA)': ('SPRAT / IRATA', True),
 'Chain Hoist Inspection and Maintenance Training': ('Hoist manufacturer or approved trainer', True),
 'Powered Industrial Truck (Forklift) Operator Certification': ('Employer-certified per OSHA 1910.178', True),
 'Aerial Work Platform (MEWP) Operator Training': ('Approved trainer per ANSI A92', True),
 'ETCP Certified Entertainment Electrician': ('ETCP', True),
 'Licensed Electrician': ('State or local licensing authority', True),
 'Laser Safety Officer Training': ('Laser Institute of America or equivalent', True),
 'Special Effects / Pyrotechnics Operator License': ('State or local authority', True),
 'FAA Part 107 Remote Pilot Certificate': ('Federal Aviation Administration', True),
 'OSHA 10-Hour (Entertainment or General Industry)': ('OSHA', True),
 'OSHA 30-Hour': ('OSHA', True),
 'First Aid / CPR / AED': ('Red Cross, AHA or equivalent', True),
 'Dante Certification (Level 1-3)': ('Audinate', False),
 'AVIXA CTS': ('AVIXA', False),
 'AVIXA CTS-D': ('AVIXA', False),
 'AVIXA CTS-I': ('AVIXA', False),
 'Shure Wireless Certification': ('Shure', False),
 'Barco E2 / S3 Certification': ('Barco', False),
 'Christie Spyder Training': ('Christie', False),
 'Analog Way Certification': ('Analog Way', False),
 'grandMA Certification': ('MA Lighting', False),
 'Disguise Certification': ('Disguise', False),
 'Crestron Certified Programmer': ('Crestron', False),
 'Q-SYS Certification': ('QSC', False),
 'CompTIA Network+': ('CompTIA', False),
}
# (department, acronym) -> [(cert, required)], plus qualification note
REQ = {
 ('Rigging','HR'): [('ETCP Certified Rigger (Arena)',True)],
 ('Rigging','UR'): [('ETCP Certified Rigger (Arena)',True)],
 ('Rigging','AR'): [('ETCP Certified Rigger (Arena)',True)],
 ('Rigging','RR'): [('Rope Access Certification (SPRAT or IRATA)',True)],
 ('Rigging','Motor Tech'): [('Chain Hoist Inspection and Maintenance Training',True)],
 ('Rigging','Rigging Supervisor'): [('ETCP Certified Rigger (Arena)',True)],
 ('Rigging','Automation Op'): [('ETCP Certified Rigger (Theatre)',False)],
 ('Labor & Logistics','Forklift Op'): [('Powered Industrial Truck (Forklift) Operator Certification',True)],
 ('Labor & Logistics','Scissor Op'): [('Aerial Work Platform (MEWP) Operator Training',True)],
 ('Labor & Logistics','Boom Op'): [('Aerial Work Platform (MEWP) Operator Training',True)],
 ('Power & Electrical','ELEC'): [('ETCP Certified Entertainment Electrician',True),('Licensed Electrician',True)],
 ('Power & Electrical','PE'): [('ETCP Certified Entertainment Electrician',True),('Licensed Electrician',True)],
 ('Power & Electrical','Power Lead'): [('ETCP Certified Entertainment Electrician',True),('Licensed Electrician',True)],
 ('Power & Electrical','Power Tech'): [('ETCP Certified Entertainment Electrician',True),('Licensed Electrician',True)],
 ('Power & Electrical','Distro Tech'): [('ETCP Certified Entertainment Electrician',True),('Licensed Electrician',True)],
 ('Lighting','ME'): [('ETCP Certified Entertainment Electrician',False)],
 ('Specialty AV & Event Technology','Laser Tech'): [('Laser Safety Officer Training',True)],
 ('Specialty AV & Event Technology','Laser Op'): [('Laser Safety Officer Training',True)],
 ('Specialty AV & Event Technology','SFX'): [('Special Effects / Pyrotechnics Operator License',True)],
 ('Specialty AV & Event Technology','FX Op'): [('Special Effects / Pyrotechnics Operator License',True)],
 ('Specialty AV & Event Technology','Drone Op'): [('FAA Part 107 Remote Pilot Certificate',True)],
 ('Production Management & Coordination','Safety Officer'): [('OSHA 30-Hour',False),('First Aid / CPR / AED',False)],
 ('Stage & Scenic','SH'): [('OSHA 10-Hour (Entertainment or General Industry)',False)],
 ('Labor & Logistics','GL'): [('OSHA 10-Hour (Entertainment or General Industry)',False)],
 ('Audio','Dante Tech'): [('Dante Certification (Level 1-3)',False)],
 ('Audio','RF'): [('Shure Wireless Certification',False)],
 ('General AV & Breakout','GAV'): [('AVIXA CTS',False)],
 ('General AV & Breakout','AV Lead'): [('AVIXA CTS',False)],
 ('Video','E2 Op'): [('Barco E2 / S3 Certification',False)],
 ('Video','S3 Op'): [('Barco E2 / S3 Certification',False)],
 ('Video','Spyder Op'): [('Christie Spyder Training',False)],
 ('Video','Aquilon Op'): [('Analog Way Certification',False)],
 ('Video','Disguise Op'): [('Disguise Certification',False)],
 ('Lighting','MA Op'): [('grandMA Certification',False)],
 ('IT & Networking','AV Programmer'): [('Crestron Certified Programmer',False),('Q-SYS Certification',False)],
 ('IT & Networking','NE'): [('CompTIA Network+',False)],
 ('IT & Networking','NT'): [('CompTIA Network+',False)],
}
SKILLS = {  # name -> (category, [(dept, acronym)])
 'Dante': ('Audio', [('Audio','A1'),('Audio','A2'),('Audio','SE'),('Audio','Dante Tech')]),
 'Yamaha CL / QL / DM Series': ('Audio', [('Audio','A1'),('Audio','FOH'),('Audio','MON'),('Audio','Show A1')]),
 'DiGiCo': ('Audio', [('Audio','A1'),('Audio','FOH'),('Audio','MON'),('Audio','Show A1')]),
 'Allen & Heath': ('Audio', [('Audio','A1'),('Audio','FOH'),('Audio','MON'),('Audio','Show A1'),('Audio','Audio Breakout')]),
 'Shure Wireless': ('Audio', [('Audio','RF'),('Audio','A2'),('Audio','Show A2')]),
 'Sennheiser Wireless': ('Audio', [('Audio','RF'),('Audio','A2'),('Audio','Show A2')]),
 'Clear-Com': ('Audio', [('Audio','COM'),('Audio','A2'),('Audio','Show A2')]),
 'FreeSpeak': ('Audio', [('Audio','COM'),('Audio','A2'),('Audio','Show A2')]),
 'RF coordination': ('Audio', [('Audio','RF'),('Audio','A1')]),
 'Barco E2': ('Video', [('Video','E2 Op'),('Video','TD'),('Video','V1')]),
 'Barco S3': ('Video', [('Video','S3 Op'),('Video','TD'),('Video','V1')]),
 'Christie Spyder': ('Video', [('Video','Spyder Op'),('Video','TD')]),
 'Analog Way Aquilon': ('Video', [('Video','Aquilon Op'),('Video','TD')]),
 'Resolume': ('Video', [('Video','Resolume Op'),('Video','MSO')]),
 'Disguise': ('Video', [('Video','Disguise Op'),('Video','MSO')]),
 'Millumin': ('Video', [('Video','Millumin Op'),('Specialty AV & Event Technology','PMAP')]),
 'LED processing': ('Video', [('Video','LED Tech'),('Video','LED Lead'),('Video','LED Eng'),('Video','LED Proc')]),
 'Projection mapping': ('Video', [('Specialty AV & Event Technology','PMAP'),('Video','PROJ'),('Video','Millumin Op')]),
 'IMAG': ('Video', [('Video','TD'),('Camera','CAM'),('Camera','CCU')]),
 'Steadicam': ('Camera', [('Camera','Steadicam')]),
 'grandMA2': ('Lighting', [('Lighting','MA Op'),('Lighting','LP'),('Lighting','LBO')]),
 'grandMA3': ('Lighting', [('Lighting','MA Op'),('Lighting','LP'),('Lighting','LBO')]),
 'Hog': ('Lighting', [('Lighting','Hog Op'),('Lighting','LP')]),
 'ETC': ('Lighting', [('Lighting','ETC Op'),('Lighting','LP')]),
 'Avolites': ('Lighting', [('Lighting','Avo Op'),('Lighting','LP')]),
 'DMX': ('Lighting', [('Lighting','Lighting Network'),('Lighting','L1'),('Lighting','L2'),('Lighting','LP')]),
 'Art-Net': ('Lighting', [('Lighting','Lighting Network'),('Lighting','LP')]),
 'sACN': ('Lighting', [('Lighting','Lighting Network'),('Lighting','LP')]),
 'vMix': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','VMIX'),('Streaming, Broadcast & Hybrid Events','SO')]),
 'OBS': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','OBS'),('Streaming, Broadcast & Hybrid Events','SO')]),
 'TriCaster': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','TC Op')]),
 'NDI': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','NDI Tech'),('Streaming, Broadcast & Hybrid Events','SE')]),
 'Zoom': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','Zoom Op'),('Streaming, Broadcast & Hybrid Events','HE Tech')]),
 'Microsoft Teams': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','Teams Op'),('Streaming, Broadcast & Hybrid Events','HE Tech')]),
 'Webex': ('Broadcast & Streaming', [('Streaming, Broadcast & Hybrid Events','Webex Op')]),
}
ALIASES = {('Audio','A1'):['A1 Audio Engineer','A1 Audio'], ('Lighting','L1'):['L1 Lighting Director'], ('Video','V1'):['V1 Video Engineer'],
  ('Video','LED Tech'):['LED Wall Tech'], ('Camera','CAM'):['Camera Op'], ('Stage & Scenic','SH'):['Stage Hand'], ('Lighting','L2'):['Lighting Tech'],
  ('Lighting','LX'):['Lighting Tech'], ('General AV & Breakout','GAV'):['AV Tech','General AV']}
key = lambda d, a, t: f"{slug(d)}/{slug(a)}/{slug(t)}"
pos_by = {(r['department'], r['acronym']): key(r['department'], r['acronym'], r['title']) for r in rows}
out = ["-- Generated by scripts/gen-av-directory.py from data/av-master-positions.tsv. Safe to run repeatedly (upserts on stable keys).",
  "insert into public.av_departments (key, name, display_order) values"]
out.append(',\n'.join(f"({q(slug(d))},{q(d)},{i+1})" for i, d in enumerate(depts)) + "\non conflict (key) do update set name = excluded.name;")
order = collections.Counter(); vals = []
for r in rows:
    d, a, t = r['department'], r['acronym'], r['title']; order[d] += 1
    mand = [c for c, req in REQ.get((d, a), []) if req]
    qn = ('Requires a verified ' + ' or '.join(mand) + '.') if mand else None
    al = ALIASES.get((d, a), [])
    vals.append(f"({q(slug(d))},{q(key(d,a,t))},{q(t)},{q(a)},{q(r['responsibility'])},array[{','.join(q(x) for x in al)}]::text[],{q(qn)},{order[d]})")
out.append("insert into public.av_positions (department_id, import_key, title, acronym, overview, aliases, qualification_required, qualification_note, display_order)\n"
  "select d.id, v.k, v.t, v.a, v.o, v.al, v.qn is not null, v.qn, v.ord from (values\n" + ',\n'.join(vals) +
  "\n) as v(dk, k, t, a, o, al, qn, ord) join public.av_departments d on d.key = v.dk\n"
  "on conflict (import_key) do update set title = excluded.title, acronym = excluded.acronym, overview = excluded.overview,\n"
  "  aliases = array(select distinct x from unnest(public.av_positions.aliases || excluded.aliases) x),\n"
  "  qualification_required = public.av_positions.qualification_required or excluded.qualification_required,\n"
  "  qualification_note = coalesce(public.av_positions.qualification_note, excluded.qualification_note);")
# Flag repeated titles or acronyms for admin review (never merged or deleted).
out.append("""update public.av_positions p set review_flag = true, review_note = f.note from (
  select p.id, concat_ws('. ',
    (select 'Same title as ' || string_agg(o.acronym || ' (' || od.name || ')', '; ') from public.av_positions o join public.av_departments od on od.id = o.department_id where lower(o.title) = lower(p.title) and o.id <> p.id),
    (select 'Acronym ' || p.acronym || ' also used by ' || string_agg(o.title || ' (' || od.name || ')', '; ') from public.av_positions o join public.av_departments od on od.id = o.department_id where lower(o.acronym) = lower(p.acronym) and o.id <> p.id)) || '.' as note
  from public.av_positions p) f
where f.id = p.id and f.note <> '.' and p.review_note is null and not p.review_resolved;""")
out.append("insert into public.av_certifications (name, issuer, safety_sensitive) values\n" + ',\n'.join(f"({q(c)},{q(i)},{'true' if sf else 'false'})" for c, (i, sf) in CERT.items()) + "\non conflict (name) do nothing;")
links = []
for (d, a), reqs in REQ.items():
    assert (d, a) in pos_by, (d, a)
    links += [f"({q(pos_by[(d,a)])},{q(c)},{'true' if req else 'false'})" for c, req in reqs]
out.append("insert into public.av_position_certifications (position_id, certification_id, required)\nselect p.id, c.id, v.req from (values\n" + ',\n'.join(links) +
  "\n) as v(k, c, req) join public.av_positions p on p.import_key = v.k join public.av_certifications c on c.name = v.c on conflict do nothing;")
out.append("insert into public.av_skills (name, category, display_order) values\n" + ',\n'.join(f"({q(n)},{q(c)},{i+1})" for i, (n, (c, _)) in enumerate(SKILLS.items())) + "\non conflict (name) do nothing;")
sl = []
for n, (c, ls) in SKILLS.items():
    for d, a in ls:
        assert (d, a) in pos_by, (d, a); sl.append(f"({q(pos_by[(d,a)])},{q(n)})")
out.append("insert into public.av_position_skills (position_id, skill_id)\nselect p.id, s.id from (values\n" + ',\n'.join(sl) +
  "\n) as v(k, n) join public.av_positions p on p.import_key = v.k join public.av_skills s on s.name = v.n on conflict do nothing;")
import json
jrows=[]
for r in rows:
    d,a=r['department'],r['acronym']; mand=[c for c,req in REQ.get((d,a),[]) if req]
    jrows.append({'department':d,'acronym':a,'title':r['title'],'responsibility':r['responsibility'],'aliases':ALIASES.get((d,a),[]),
      **({'qualification_note':'Requires a verified ' + ' or '.join(mand) + '.'} if mand else {})})
json.dump(jrows, open('data/av-master-positions.json','w'), indent=0)
# Links-only SQL (certifications, skills and their position links), run after the positions import.
links_sql=[x for x in out if x.startswith('insert into public.av_certifications') or x.startswith('insert into public.av_position_certifications') or x.startswith('insert into public.av_skills') or x.startswith('insert into public.av_position_skills')]
open('supabase/seed-av-links.sql','w').write('\n'.join(links_sql)+'\n')
open(sys.argv[1], 'w').write('\n'.join(out) + '\n')
print(len(rows), 'positions,', len(depts), 'departments,', len(SKILLS), 'skills,', len(CERT), 'certifications')
