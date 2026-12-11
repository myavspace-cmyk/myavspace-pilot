import json,sys,os
d=sys.argv[1]
wr=[]
for l in open(d+'/bwrap.jsonl'):
    a=json.loads(l)
    if a==['--version']: continue
    t=a[-1]
    k='git-add.sh README.md' if 'git-add.sh README.md' in t else 'git status' if 'git status' in t else 'git-push.sh' if 'git-push.sh' in t else 'pwd (non-excluded control)'
    wr.append(k)
res=json.load(open(d+'/results.json'))
print(f"{os.path.basename(d)}: sandbox-wrapped calls = {wr}")
for r,c in zip(res,json.load(open(d+'/script.json'))):
    c = c if isinstance(c, str) else c['tool'] + ' ' + c['input']['file_path']
    print(f"   {c[-45:]!r:50} -> error={r['is_error']} {r['text'][:50]!r}")
