# rpccompat.py <src dir> <db>: every rpc("name", {p_...}) call in the app must resolve to exactly one function in <db>
import re, sys, subprocess, pathlib, json
src, db = sys.argv[1], sys.argv[2]
calls = {}
for f in pathlib.Path(src).rglob('*.ts*'):
    t = f.read_text()
    for m in re.finditer(r'\.rpc\(\s*["\'](\w+)["\']\s*(,\s*\{)?', t):
        name = m.group(1); keys = set()
        if m.group(2):
            depth, i = 1, m.end()
            while depth and i < len(t):
                depth += {'{':1,'}':-1}.get(t[i],0); i += 1
            body = t[m.end():i-1]
            keys = set(re.findall(r'\b(p_\w+)\s*:', body)) | set(re.findall(r'(?<![\w.])(p_\w+)\s*[,}]', body + '}'))
        calls.setdefault(name, []).append((frozenset(keys), f"{f.relative_to(src)}"))
q = """select p.proname, coalesce(array_to_json(p.proargnames)::text,'[]'), p.pronargs, p.pronargdefaults,
  coalesce(array_to_json(p.proargmodes)::text,'null') from pg_proc p where p.pronamespace='public'::regnamespace"""
out = subprocess.run(['psql','-h','/tmp','-p','5499','-U','postgres','-d',db,'-At','-F','|','-c',q],capture_output=True,text=True).stdout
fns = {}
for line in out.strip().split('\n'):
    n, names, nargs, ndef, modes = line.split('|')
    names = json.loads(names); modes = json.loads(modes)
    ins = [a for k,a in enumerate(names) if modes is None or modes[k] in ('i','b','v')][:int(nargs)]
    fns.setdefault(n, []).append((ins, int(ndef)))
bad = 0; total = 0
for name, uses in sorted(calls.items()):
    for keys, where in set(uses):
        total += 1
        cands = [(ins, nd) for ins, nd in fns.get(name, []) if keys <= set(ins) and set(ins[:len(ins)-nd]) <= keys]
        if len(cands) != 1:
            bad += 1; print(f"FAIL {name}({','.join(sorted(keys))}) in {where}: {len(cands)} matching functions")
print(f"{db}: {total} distinct app calls, {total-bad} resolve to exactly one function, {bad} fail")
