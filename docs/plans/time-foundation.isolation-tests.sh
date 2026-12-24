#!/bin/sh
# INERT DRAFT. Never run from CI. Requires a separately approved disposable
# harness, its freshly created stack manifest, synthetic fixtures and mapping.
# Invoke only after separate approval, from a clean environment. No stack
# creation, network exposure, SQL execution or production access is authorized.
# The separately approved trusted harness must supply a private JSON manifest:
# approval_id, nonce, head, created_at, network_id, system_identifier, containers
# (service -> full container ID), synthetic_only, synthetic_jwt,
# synthetic_mapping_file, synthetic_mapping_sha256, rollback_event,
# rollback_event_zone, and cases. Each case has distinct synthetic brief,
# quote, other_quote, planner, outsider and production UUIDs. Cases are
# C1/C1_reverse/C2/C2_reverse/C3/C4/C5/C6/C7/C10/C10_reverse.
# The harness creates the sentinel and labels before invocation. Its
# provenance and isolation must be independently reviewed before use.
set -eu
exec python3 - "$0" "$@" <<'PY'
import os, sys, json, re, uuid, time, subprocess, pathlib, hashlib, threading, queue
from datetime import datetime, timezone

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

require(len(sys.argv) == 4, "Usage: sh docs/plans/time-foundation.isolation-tests.sh APPROVAL_ID HARNESS_MANIFEST")
script_path, approval, manifest_path = sys.argv[1:]
require(re.fullmatch(r"MAVS-[A-Za-z0-9-]{8,100}", approval), "Explicit approval ID required")
# BEGIN ENV CHECK (revision 2; tested offline by extracting this block)
ALLOWED_ENV = {"PATH","HOME","LANG","LC_ALL","TERM","TMPDIR","USER","LOGNAME","SHELL"}
def check_environment(environ, cwd):
    # A POSIX sh exports PWD; bash may also set SHLVL and _. These are accepted only
    # with values that carry no outside configuration: PWD must be the working
    # directory itself, SHLVL a small number, _ an absolute path to sh, bash, dash
    # or python3. Everything else must be on the allowlist.
    extra = set(environ) - ALLOWED_ENV
    require(extra <= {"PWD","SHLVL","_"}, "Use a clean allowlisted environment")
    if "PWD" in environ:
        require(os.path.isabs(environ["PWD"]) and
                os.path.realpath(environ["PWD"]) == os.path.realpath(cwd), "PWD must be the working directory")
    if "SHLVL" in environ:
        require(re.fullmatch(r"[0-9]{1,2}", environ["SHLVL"]), "Unexpected SHLVL")
    if "_" in environ:
        require(os.path.isabs(environ["_"]) and
                re.fullmatch(r"(sh|bash|dash|python3(\.[0-9]+)?)", os.path.basename(environ["_"])), "Unexpected _")
    require(not any("://" in v or re.search(r"(?i)supabase|postgres|service.role|production|docker|pythonpath", k)
                    for k,v in environ.items()), "Unexpected environment credentials or URLs")
# END ENV CHECK
check_environment(dict(os.environ), os.getcwd())
# BEGIN CHECKOUT CHECK (revision 3; tested offline by extracting this block)
HARNESS_PATH = "docs/plans/time-foundation.isolation-tests.sh"
def check_checkout(head, script, cwd, git):
    # The checkout must be the clean Git worktree of the pinned commit, the
    # working directory must be its top level, and the script being executed
    # must be the committed harness file at that commit.
    require(re.fullmatch(r"[a-f0-9]{40}", head or ""), "Pinned commit required")
    require(os.path.realpath(git("rev-parse", "--show-toplevel")) == os.path.realpath(cwd),
            "Run from the top of the pinned checkout")
    require(git("rev-parse", "HEAD") == head, "Checkout is not the pinned commit")
    require(git("status", "--porcelain", "--untracked-files=all", "--ignored=no") == "", "Checkout is not clean")
    require(os.path.realpath(script) == os.path.realpath(os.path.join(cwd, HARNESS_PATH)),
            "Harness must be run from the pinned checkout's own file")
    require(git("hash-object", "--", HARNESS_PATH) == git("rev-parse", head + ":" + HARNESS_PATH),
            "Running harness differs from the pinned commit")
# END CHECKOUT CHECK
def git(*args):
    p = subprocess.run(["git","-c","core.fsmonitor=false","-C",os.getcwd(),*args], text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
    require(p.returncode == 0, "git " + args[0] + " failed")
    return p.stdout.strip()
mp = pathlib.Path(manifest_path)
require(mp.is_file() and not mp.is_symlink(), "Expected trusted harness manifest")
require(mp.stat().st_uid == os.getuid() and not mp.stat().st_mode & 0o077, "Manifest must be private")
m = json.loads(mp.read_text())
require(m["approval_id"] == approval and re.fullmatch(r"[a-f0-9]{32,64}", m["nonce"]), "Approval/nonce mismatch")
created = datetime.fromisoformat(m["created_at"].replace("Z","+00:00"))
require(0 <= (datetime.now(timezone.utc)-created).total_seconds() <= 7200, "Manifest is stale")
check_checkout(m.get("head"), script_path, os.getcwd(), git)
def run(args, data=None, check=True):
    p = subprocess.run(args, input=data, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120)
    if check and p.returncode: raise RuntimeError("Command failed: " + p.stderr[-1200:])
    return p
def docker(*args): return run(["docker", *args]).stdout
endpoint = json.loads(docker("context","inspect"))[0]["Endpoints"]["docker"]["Host"]
require(endpoint.startswith("unix:///"), "Only local Docker socket allowed")
network = json.loads(docker("network","inspect",m["network_id"]))[0]
require(network["Id"] == m["network_id"] and network["Internal"] is True, "Network must be internal")
require(network.get("Labels",{}).get("myavspace.disposable.run") == m["nonce"], "Network provenance mismatch")
pins = {}
for line in pathlib.Path(".github/workflow-drafts/supabase-images.lock").read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, tag, digest = line.split()
        pins[name] = digest
ids = m["containers"]
require(isinstance(ids,dict) and {"postgres","postgrest"} <= set(ids), "Missing database or REST container")
require(all(re.fullmatch(r"[a-f0-9]{64}", x) for x in ids.values()), "Full container IDs required")
require(set(network.get("Containers",{})) == set(ids.values()), "Unexpected network members")
containers = {}
for name, cid in ids.items():
    require(name in pins, "Unpinned service")
    c = json.loads(docker("inspect",cid))[0]; containers[name] = c
    require(c["Id"] == cid and c["State"]["Running"] and
            c["Config"]["Labels"].get("myavspace.disposable.run") == m["nonce"], "Container provenance mismatch")
    require(set(c["NetworkSettings"]["Networks"]) == {network["Name"]}, "Container has another network")
    require(not c["HostConfig"]["Privileged"] and not c["HostConfig"].get("CapAdd")
            and c["HostConfig"].get("PidMode") != "host", "Privileged container refused")
    require(all(v["Type"] in ("volume","tmpfs") for v in c.get("Mounts",[])), "Host bind mount refused")
    img = json.loads(docker("image","inspect",c["Image"]))[0]
    require(any(d.endswith("@"+pins[name]) for d in img.get("RepoDigests",[])), "Image digest mismatch")
    # Revision 2: no published ports at all. REST is reached inside the internal network.
    require(not any((c["NetworkSettings"].get("Ports") or {}).values())
            and not c["HostConfig"].get("PortBindings"), "Published port refused")
db = ["docker","exec","-i",ids["postgres"],"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"]
def query(sql, check=True):
    return run(db+["-f","-"], sql, check)
# First database connection is explicitly read-only. No writes have occurred.
identity = query("set default_transaction_read_only=on;\n"
    "select system_identifier::text from pg_control_system();\n"
    "select nonce from public.mavs_disposable_sentinel;\n").stdout.splitlines()
require(identity == [str(m["system_identifier"]),m["nonce"]], "Database identity mismatch")
require(m.get("synthetic_only") is True, "Synthetic fixtures required")
rest_host = containers["postgrest"]["Name"].lstrip("/")
require(rest_host == "mavs-" + m["nonce"] + "-postgrest", "Unexpected PostgREST container name")
# BEGIN REST CLIENT (revision 2; pure functions, tested offline by extracting this block)
def rest_request(host, path, payload, token):
    body = json.dumps(payload, separators=(",",":")).encode()
    require(re.fullmatch(r"mavs-[a-f0-9]{32}-postgrest", host) and re.fullmatch(r"/[a-z_/]+", path), "Bad request target")
    require(re.fullmatch(r"[A-Za-z0-9_.-]+", token), "Bad token")
    head = (f"POST {path} HTTP/1.1\r\nHost: {host}:3000\r\nContent-Type: application/json\r\n"
            f"Authorization: Bearer {token}\r\nContent-Length: {len(body)}\r\nConnection: close\r\n\r\n")
    return head.encode() + body
def rest_response(raw):
    head, sep, body = raw.partition(b"\r\n\r\n")
    require(sep and head.startswith(b"HTTP/1."), "Malformed REST response")
    lines = head.decode("latin-1").split("\r\n")
    status = int(lines[0].split()[1])
    headers = {k.strip().lower(): v.strip() for k, _, v in (l.partition(":") for l in lines[1:])}
    require(headers.get("server","").lower().startswith("postgrest"), "Response is not from PostgREST")
    if headers.get("transfer-encoding","").lower() == "chunked":
        out = b""
        while True:
            size, _, rest = body.partition(b"\r\n")
            n = int(size.split(b";")[0], 16)
            if n == 0: break
            out, body = out + rest[:n], rest[n+2:]
        body = out
    elif "content-length" in headers:
        require(len(body) >= int(headers["content-length"]), "Truncated REST response")
        body = body[:int(headers["content-length"])]
    try:
        data = json.loads(body) if body.strip() else None
    except ValueError:
        # A 503 while PostgREST starts may carry a plain-text body; it is retried.
        require(status == 503, "Non-JSON REST response (status " + str(status) + ")")
        data = None
    return status, data
def rest_transient(status, data):
    # Startup and schema-cache (re)load answers; retried within the same deadline.
    code = data.get("code") if isinstance(data, dict) else None
    return status == 503 or code in ("PGRST000","PGRST001","PGRST002","PGRST003")
# END REST CLIENT
def rest_call(path, payload):
    # Sent from inside the PostgreSQL container over the internal network; the
    # request (with the synthetic JWT) goes on stdin, never in arguments.
    p = subprocess.run(["docker","exec","-i",ids["postgres"],"timeout","20","bash","-c",
                        'exec 3<>/dev/tcp/"$1"/3000 && cat >&3 && cat <&3',"bash",rest_host],
                       input=rest_request(rest_host, path, payload, token), stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, timeout=30)
    if p.returncode != 0: return None
    return rest_response(p.stdout)
token = m["synthetic_jwt"]
require(isinstance(token,str) and token.count(".")==2, "Synthetic JWT required")
def uid(v): return str(uuid.UUID(v))
cases = m["cases"]
for k in ("C1","C1_reverse","C2","C2_reverse","C3","C4","C5","C6","C7","C10","C10_reverse"):
    for field in ("brief","quote","other_quote","planner","outsider","production"):
        uid(cases[k][field])
# Mapping must be independently prepared for the synthetic stack, never
# derived from a production connection. It creates both temporary tables.
mapping_path = pathlib.Path(m["synthetic_mapping_file"])
mapping = mapping_path.read_text()
require(hashlib.sha256(mapping.encode()).hexdigest() == m["synthetic_mapping_sha256"], "Mapping mismatch")
root = pathlib.Path("docs/plans/migration-drafts")
forward = (root/"1-time-foundation.sql").read_text()
rollback = (root/"1-time-foundation.rollback-draft.sql").read_text()
reapply = (root/"1-time-foundation.reapply-draft.sql").read_text()
def migrate(sql, expect=True, map_first=False, mapping_extra=""):
    # Re-apply has an explicit transaction for standalone review. Strip only
    # its exact wrapper when combining with the mapping in one transaction.
    if map_first and sql.startswith("-- DRAFT ONLY. Run only after"):
        require(sql.count("\nbegin;")==1 and sql.rstrip().endswith("commit;"), "Unexpected re-apply wrapper")
        sql=sql.replace("\nbegin;", "\n", 1).rstrip()[:-len("commit;")]
    args = db + (["--single-transaction"] if map_first else []) + ["-f","-"]
    p=run(args, (mapping+"\n"+mapping_extra+"\n" if map_first else "")+sql, False)
    require((p.returncode==0)==expect, "Unexpected migration result: "+p.stderr[-1000:])
def auth(user, sql):
    return "begin; set local role authenticated; set local \"request.jwt.claim.sub\" = '"+uid(user)+"'; "+sql
def award(c, zone=None, confirm="false", other=False):
    q=uid(c["other_quote"] if other else c["quote"])
    return "select public.select_quote_request('"+q+"',"+("null" if zone is None else "'"+zone+"'")+","+confirm+");"
def setter(c, zone):
    return "select public.set_brief_time_zone('"+uid(c["brief"])+"','"+zone+"');"
def close(c): return "select public.close_brief('"+uid(c["brief"])+"');"
def call(c, stmt, user="planner", expect=True):
    p=query(auth(c[user],stmt+" rollback;"), False)
    require((p.returncode==0)==expect, "Unexpected RPC outcome")
    return p.stdout
def rest_shape(extra, expected):
    query("notify pgrst, 'reload schema';")
    payload={"p_req":"00000000-0000-0000-0000-000000000000"}
    if extra: payload.update(p_time_zone="America/Chicago",p_confirm_zone_change=False)
    deadline=time.monotonic()+15
    last="no response"
    while True:
        r = rest_call("/rpc/select_quote_request", payload)
        if r is None:
            last = "connection to PostgREST failed inside the network"
        elif rest_transient(*r):
            last = "PostgREST still loading its schema cache (" + str(r[1].get("code") if isinstance(r[1],dict) else r[0]) + ")"
        else:
            data = r[1]; code = data.get("code") if isinstance(data,dict) else None
            if (expected and code == "P0001") or (not expected and code == "PGRST202"): return
            # The cache reloads asynchronously after NOTIFY, so the other signature's
            # answer can still appear briefly; it is retried within the deadline too.
            last = "unexpected code " + str(code)
        require(time.monotonic()<deadline, "PostgREST did not reach the expected signature (" + last + ")")
        time.sleep(0.5)
def snapshot():
    # Normalize ACLs by role name rather than OIDs or array ordering.
    return query("""select jsonb_build_object(
      'functions',(select jsonb_agg(jsonb_build_array(p.proname,pg_get_function_identity_arguments(p.oid),
        md5(pg_get_functiondef(p.oid)),pg_get_userbyid(p.proowner),
        (select jsonb_agg(jsonb_build_array(coalesce(pg_get_userbyid(a.grantee),'PUBLIC'),a.privilege_type,a.is_grantable)
          order by a.grantee,a.privilege_type) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a))
         order by p.proname,pg_get_function_identity_arguments(p.oid))
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
         and p.proname in ('select_quote_request','set_brief_time_zone','create_brief','local_instants',
          'assert_local_time','call_span','trg_valid_time_zone','create_staffing_request','update_position_request',
          'create_position_request','change_call','send_offer','add_change_position')),
      'triggers',(select jsonb_agg(pg_get_triggerdef(oid) order by tgname) from pg_trigger
         where tgname in ('events_time_zone_valid','briefs_time_zone_valid') and not tgisinternal),
      'columns',(select jsonb_agg(jsonb_build_array(table_name,column_name,data_type,is_nullable)
         order by table_name,column_name) from information_schema.columns where table_schema='public'
         and (table_name,column_name) in (('events','time_zone'),('briefs','time_zone'),
         ('staffing_requests','call_fold'),('staffing_requests','call_time'),('offers','tbd_agreed_at'))),
      'constraints',(select jsonb_agg(pg_get_constraintdef(oid) order by conname) from pg_constraint
         where conrelid='public.staffing_requests'::regclass and conname='staffing_requests_call_fold_check')
    )::text;""").stdout.strip()
class Session:
    def __init__(self, name):
        self.p=subprocess.Popen(db+["-f","-"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,text=True,bufsize=1)
        self.lines=queue.Queue()
        def reader():
            for line in self.p.stdout: self.lines.put(line)
            self.lines.put(None)
        threading.Thread(target=reader,daemon=True).start()
        self.send("set application_name='"+name+"';")
    def send(self,sql):
        self.p.stdin.write(sql+"\n"); self.p.stdin.flush()
    def marker(self):
        self.send("\\echo __LOCK_HELD__")
        end=time.monotonic()+15
        while time.monotonic()<end:
            line=self.lines.get(timeout=max(.01,end-time.monotonic()))
            require(line is not None,"Session A failed before acquiring lock")
            if line.strip()=="__LOCK_HELD__": return
        raise RuntimeError("Session A timed out")
    def finish(self,sql,expected):
        self.send(sql); self.p.stdin.close()
        rc=self.p.wait(timeout=20)
        require((rc==0)==expected,"Unexpected concurrent RPC result")
def race(key, first, second, second_ok):
    c=cases[key]; name="mavs_"+uuid.uuid4().hex
    a=Session(name+"_a"); b=Session(name)
    try:
        a.send(auth(c["planner"],first)); a.marker()
        b.send(auth(c["planner"],second))
        end=time.monotonic()+15; waiting=False
        while time.monotonic()<end:
            require(b.p.poll() is None,"Session B exited before lock wait")
            waiting=query("select exists(select 1 from pg_stat_activity where application_name='"+name+
              "' and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0);").stdout.strip()=="t"
            if waiting: break
        require(waiting,"Session B never waited on a lock")
        a.finish("commit;",True)
        b.finish("commit;",second_ok)
    finally:
        for session in (a,b):
            if session.p.poll() is None: session.p.kill()
def assert_zone(key, expected, awarded=True):
    c=cases[key]
    sql=("select b.time_zone || '|' || coalesce(e.time_zone,'') from public.briefs b "
         "left join public.events e on e.id=b.awarded_event where b.id='"+uid(c["brief"])+"';")
    require(query(sql).stdout.strip()==expected+"|"+(expected if awarded else ""), "Zone mismatch")
# All commands below mutate only the verified disposable stack. Approval is
# required before invoking this script. The harness destroys it after the run.
migrate(forward,map_first=True)
initial=snapshot()
acl=query("""select
  (select count(*)=1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='select_quote_request')
  and has_function_privilege('authenticated','public.select_quote_request(uuid,text,boolean)','execute')
  and not has_function_privilege('anon','public.select_quote_request(uuid,text,boolean)','execute')
  and not has_function_privilege('authenticated','public.local_instants(date,time,text)','execute')
  and not has_function_privilege('authenticated','public.assert_local_time(date,time,text)','execute')
  and not exists (select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.oid='public.select_quote_request(uuid,text,boolean)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE');""").stdout.strip()
require(acl=="t","Unexpected function grants")
# Record the live writer and table-policy inventory in the isolated result.
inventory=query("""select jsonb_build_object(
 'writers',(select jsonb_agg(jsonb_build_array(p.proname,pg_get_function_identity_arguments(p.oid),
   pg_get_userbyid(p.proowner),p.prosecdef,p.proacl::text) order by p.proname,p.oid)
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
   and p.prosrc ~* '(briefs|quote_requests)'),
 'tables',(select jsonb_agg(jsonb_build_array(c.relname,pg_get_userbyid(c.relowner),c.relacl::text,c.relrowsecurity)
   order by c.relname) from pg_class c where c.oid in ('public.briefs'::regclass,'public.quote_requests'::regclass)),
 'policies',(select jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname) from pg_policies p
   where p.schemaname='public' and p.tablename in ('briefs','quote_requests'))
 )::text;""").stdout.strip()
print("Disposable writer/grant inventory:",inventory)
rest_shape(False,True); rest_shape(True,True)
migrate(rollback)
rest_shape(False,True); rest_shape(True,False)
c=cases["C7"]
call(c,"select public.select_quote_request('"+uid(c["quote"])+"');")
# Retained data conflicts and missing mappings must refuse re-apply.
event=uid(m["rollback_event"])
query("update public.events set time_zone='Invalid/Zone' where id='"+event+"';")
migrate(reapply,expect=False,map_first=True)
query("update public.events set time_zone=null where id='"+event+"';")
migrate(reapply,expect=False,map_first=True,
        mapping_extra="delete from _tz_mapping where event_id='"+event+"';")
zone=m["rollback_event_zone"]
require(re.fullmatch(r"[A-Za-z_]+/[A-Za-z_]+",zone),"Invalid fixture zone")
# A missing retained value is filled only from the reviewed mapping.

migrate(forward,expect=False,map_first=True)
migrate(reapply,map_first=True)
require(snapshot()==initial,"Forward/re-apply catalog mismatch")
require(query("select time_zone from public.events where id='"+event+"';").stdout.strip()==zone,
        "Reviewed mapping was not restored")
rest_shape(False,True); rest_shape(True,True)
print("C8/C9/C11/C12: signature, ACL snapshot, rollback and re-apply checks passed")
dst=query("""select
  cardinality(public.local_instants('2026-03-08','02:30','America/New_York'))=0
  and cardinality(public.local_instants('2026-11-01','01:30','America/New_York'))=2
  and cardinality(public.local_instants('2026-04-05','01:45','Australia/Lord_Howe'))=2
  and cardinality(public.local_instants('2026-10-04','02:15','Australia/Lord_Howe'))=0
  and cardinality(public.local_instants('2026-10-25','01:30','Antarctica/Troll'))=2;""").stdout.strip()
require(dst=="t","PostgreSQL DST fixtures failed")
started=time.monotonic()
bench=query("""select sum(cardinality(public.local_instants(date '2026-01-01'+n,
  time '12:00','America/New_York'))) from generate_series(1,100) n;""").stdout.strip()
require(bench=="100","DST benchmark result mismatch")
print("PostgreSQL DST fixtures passed; 100 probes elapsed seconds:",round(time.monotonic()-started,3))
print("Database timezone catalog count:",query("select count(*) from pg_timezone_names;").stdout.strip())
# Fixtures must be separate open, quoted, synthetic briefs with no zone.
c=cases["C4"]; call(c,award(c,"Invalid/Zone"),expect=False)
c=cases["C5"]
for who in ("outsider","production"):
    call(c,award(c,"America/Chicago"),who,False)
    call(c,setter(c,"America/Chicago"),who,False)
c=cases["C6"]
call(c,setter(c,"America/Chicago")+setter(c,"America/New_York"),expect=False)
c=cases["C7"]
call(c,award(c),expect=False)
call(c,setter(c,"America/Chicago")+"select public.select_quote_request('"+uid(c["quote"])+"');")
# Confirmation tests are rolled back after each case.
for flag in ("null","false","true"):
    call(c,setter(c,"America/Chicago")+award(c,"America/New_York",flag),expect=flag=="true")
call(c,setter(c,"America/Chicago")+setter(c,"America/Chicago")+award(c,"America/Chicago"))
call(c,setter(c,"America/Chicago")+award(c,"America/Chicago")+setter(c,"America/Chicago"),expect=False)
call(c,setter(c,"America/Chicago")+award(c,"America/Chicago")+award(c,"America/Chicago"),expect=False)
call(c,"select public.close_brief('"+uid(c["brief"])+"');"+setter(c,"America/Chicago"),expect=False)
anon=query("begin; set local role anon; select public.select_quote_request('"+uid(c["quote"])+"'); rollback;",False)
require(anon.returncode!=0,"Anonymous award unexpectedly succeeded")
call(c,award(c,""),expect=False)
print("C4-C7: invalid input, authorization, setter and confirmation checks passed")
race("C1",award(cases["C1"],"America/Chicago"),setter(cases["C1"],"America/New_York"),False)
assert_zone("C1","America/Chicago")
race("C1_reverse",setter(cases["C1_reverse"],"America/New_York"),
     award(cases["C1_reverse"],"America/Chicago"),False)
assert_zone("C1_reverse","America/New_York",False)
race("C2",setter(cases["C2"],"America/Chicago"),award(cases["C2"],"America/New_York","true"),True)
assert_zone("C2","America/New_York")
race("C2_reverse",award(cases["C2_reverse"],"America/Chicago"),
     setter(cases["C2_reverse"],"America/New_York"),False)
assert_zone("C2_reverse","America/Chicago")
race("C3",award(cases["C3"],"America/Chicago"),award(cases["C3"],"America/New_York","true",True),False)
assert_zone("C3","America/Chicago")
race("C10",award(cases["C10"],"America/Chicago"),close(cases["C10"]),False)
assert_zone("C10","America/Chicago")
race("C10_reverse",close(cases["C10_reverse"]),award(cases["C10_reverse"],"America/Chicago"),False)
require(query("select status from public.briefs where id='"+uid(cases["C10_reverse"]["brief"])+"';").stdout.strip()=="closed",
        "Close did not win")
print("C1-C3/C10: lock-wait checks passed; destroy disposable stack")
PY
