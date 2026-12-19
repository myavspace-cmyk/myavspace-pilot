#!/bin/sh
# Run from repo root after fetching origin. Git >=2.43 and Python >=3.9.
# Prints a tree ID only. Uses disposable index and unreachable ancestry objects.
# No checkout, ref updates, prior candidate, or arbitrary conflict fallback.
set -eu
test "$#" = 0 || exit 2
tmp=$(mktemp -d)
trap 'rm -f "$tmp/index" "$tmp/index.lock"; rmdir "$tmp"' EXIT
GIT_INDEX_FILE="$tmp/index" GIT_NO_REPLACE_OBJECTS=1 python3 - <<'PY'
import re
import subprocess as sp
from pathlib import Path

base = "dd6f7695de51e93accb770fc2209470f379b2fa7"
directory = Path("docs/plans/release")
manifest = directory / "approved-heads.txt"


def git(*args, data=None):
    return sp.check_output(["git", *args], input=data).decode().rstrip("\n")


def require(condition, label):
    if not condition:
        raise SystemExit(f"RC refused at {label}")


def put(path, content, mode="100644"):
    blob = git("hash-object", "-w", "--stdin", data=content)
    git("update-index", "--add", "--cacheinfo", mode, blob, path)


def normalize(data):
    return re.sub(rb"^(<<<<<<<|>>>>>>>) [0-9a-f]{40}$", rb"\1", data, flags=re.M)


# Exact preimages including all surrounding code, ignoring temporary commit IDs.
preimages = {
    (53, "events/[id]/page.tsx"): "ccb8a031496b3df26197bf9fd6ceb001e1c7bf1c",
    (54, "events/[id]/Changes.tsx"): "2ef8dd57198bd8bd3f978859f9df9caab008fbb2",
    (60, "FreelancerHome.tsx"): "f8fdd89146255a0ce413c01c046fc6a1aa9728f2",
    (60, "schedule/page.tsx"): "74d050be5df37d61441568fed0059978f9fce99e",
    (65, "FreelancerHome.tsx"): "8e115f7bf15af3fcbf548208633bb6cff91994e7",
    (65, "requests/actions.ts"): "e87ed8aa2356a6f6bb12130e40d1a25a320912b2",
    (65, "team/page.tsx"): "134ff9d358646316bfad5bbf70dc4a50df0a11fc",
    (76, "FreelancerHome.tsx"): "2655062ac18384dc8497ea66baa08262f7a070fb",
    (76, "Shell.tsx"): "ebcebd1af807c13adeeed4ee3e4a5bcb216a7539",
    (76, "events/[id]/page.tsx"): "f85c115062766525b47a8712c7fc242bcfa135d4",
    (76, "page.tsx"): "e8f1b76c48563d94244b090162201e4ec0e86882",
    (76, "requests/page.tsx"): "16bc683eb7d0b5cd29388306463129d054e1bb3b",
    (76, "team/page.tsx"): "7737f85c366429cb856f21124ed96bbc754137c0",
}


def resolve(n, path, data):
    require(git("hash-object", "--stdin", data=normalize(data)) == preimages[n, path], (n, path))
    # Zero-based slices on guarded preimages. Preserve finance, viewer and pay gates.
    a = data.decode().splitlines(True)
    if n == 53:
        a[57:67] = a[58:60] + [a[64], a[61]]
    elif n == 54:
        a[20:28] = a[21:23] + [a[26]]
    elif n == 60 and path == "FreelancerHome.tsx":
        a[183:189] = [a[184].replace("</span><Chip", "{protect && offerNote(r)}</span><Chip"), a[185]]
        a[40:45] = [a[41].replace("event_id,", "event_id, sent_at,")]
        a[16:21] = [a[19].replace("Offer = {", "Offer = { offer_pay: Pay;")]
    elif n == 60:
        a[77:82] = [a[80].replace("Number(r.offer_pay?.pay_rate ?? 0)", "r.offer_pay")]
        a[64:69] = [a[65].replace("event_id: string;", "event_id: string; sent_at: string | null;")]
        a[52:57] = [a[53].replace("event_id,", "event_id, sent_at,")]
        a[14:19] = [a[17].replace("pay?: number", "pay?: Pay")]
    elif n == 65 and path == "requests/actions.ts":
        a[5:11] = [a[6], a[8], a[9]]
    elif n == 65:
        del a[7]  # duplicate featureOn import
    elif path == "FreelancerHome.tsx":
        a[38:43] = [a[39].replace("call_time, hours)", "call_time, hours, labor_org)")]
    elif path == "Shell.tsx":
        a[9:16] = a[10:13]
    elif path == "events/[id]/page.tsx":
        a[60:69] = a[61:63] + [a[67]]
    elif path == "page.tsx":
        del a[17]  # duplicate featureOn import
    elif path == "requests/page.tsx":
        a[41:50] = a[42:44] + [a[47], a[45]]
    elif path == "team/page.tsx":
        a[35:43] = [a[40]] + a[37:39]
    result = "".join(a).encode()
    require(not re.search(rb"^(<<<<<<<|=======|>>>>>>>)", result, re.M), path)
    return result


require(git("hash-object", manifest) == "ce70bd11053d1ed51e8ad7bc3468484a4211da0f", manifest)
pins = [line.split() for line in manifest.read_text().splitlines() if not line.startswith("#")]
for number, branch, sha in [["base", "main", base], *pins]:
    require(git("rev-parse", "refs/remotes/origin/" + branch) == sha, number)

current = base
for number, branch, sha in pins:
    n = int(number)
    run = sp.run(["git", "-c", "merge.conflictStyle=merge", "merge-tree", "--write-tree",
                  "--name-only", current, sha], stdout=sp.PIPE, text=True)
    tree, *conflicts = run.stdout.partition("\n\n")[0].splitlines()
    paths = {p for step, p in preimages if step == n}
    duplicates = {65: {"FreelancerHome.tsx", "team/page.tsx"}, 76: {"page.tsx"}}.get(n, set())
    require(run.returncode == int(bool(conflicts)) and
            set(conflicts) == {"src/app/" + p for p in paths - duplicates}, n)
    git("read-tree", tree)
    for path in sorted(paths):
        full = "src/app/" + path
        put(full, resolve(n, path, sp.check_output(["git", "show", tree + ":" + full])))
    tree = git("write-tree")
    current = git("commit-tree", tree, "-p", current, "-p", sha, "-m", number)

for path in ["docs/plans/financial-privacy.migration-draft.sql",
             "docs/plans/crew-compensation-privacy.migration-draft.sql",
             "tests/unit/labor-department.test.mjs"]:
    require(git("rev-parse", tree + ":" + path) == git("rev-parse", pins[3][2] + ":" + path), path)

require(tree == "34128dc50b37dcd3dd39f56e038db5e9c435136a", "integrated tree")
put(manifest, manifest.read_bytes())
script = directory / "rebuild-rc.sh"
put(script, script.read_bytes(), "100755")
print(git("write-tree"))
PY
