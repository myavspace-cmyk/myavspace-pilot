#!/bin/bash
# Credential-free reproduction against the CURRENT claude.yml in a checkout: same settings, allowed and denied tools,
# env scrub and permission mode; a scripted mock API sends the tool calls in <script.json>.
# Usage: run2.sh <case> <repo-checkout> <script.json> <port> [extra env assignments...]
set -u
CASE=$1; REPO=$(cd "$2" && pwd); SCRIPT=$(readlink -f "$3"); PORT=$4; shift 4
T=$(cd "$(dirname "$0")" && pwd)
OUT=${REPRO_OUT:-/tmp/claude-repro}
export REPRO_DIR=$OUT/$CASE; rm -rf "$REPRO_DIR"; mkdir -p "$REPRO_DIR"
SHA=d305b0f28abc435c6c13fb5a49abec683fbfc74f
W=/home/runner/work/_actions/anthropics/claude-code-action/$SHA/scripts
WS=/home/runner/work/myavspace-pilot/myavspace-pilot
mkdir -p $W
for n in git-add git-commit git-push git-rm; do printf '#!/bin/bash\necho "FIXTURE %s ran"\n' $n > $W/$n.sh; chmod 755 $W/$n.sh; done
rm -rf $WS; mkdir -p $WS; (cd $WS && git init -q && echo "# fixture" > README.md && git add README.md && git -c user.email=f@x -c user.name=f commit -qm init)
H=$OUT/home-$CASE; rm -rf $H; mkdir -p $H/.claude
python3 - "$REPO/.github/workflows/claude.yml" "$H/.claude/settings.json" "$REPRO_DIR/args.json" <<'PY'
import json, sys, yaml, shlex
w = yaml.safe_load(open(sys.argv[1]))
step = next(s for s in w["jobs"]["claude"]["steps"] if str(s.get("uses", "")).startswith("anthropics/claude-code-action"))
s = json.loads(step["with"]["settings"].replace("${{ runner.temp }}", "/home/runner/work/_temp")); s["enableAllProjectMcpServers"] = True
json.dump(s, open(sys.argv[2], "w"))
args = []
for line in step["with"]["claude_args"].strip().split("\n"):
    if line.startswith("--append-system-prompt"): continue
    args += shlex.split(line)
# The action adds its git wrappers to the allowed tools in tag mode; reproduce that.
W = "/home/runner/work/_actions/anthropics/claude-code-action/d305b0f28abc435c6c13fb5a49abec683fbfc74f/scripts"
i = args.index("--allowedTools"); args[i+1] += "," + ",".join(f"Bash({W}/{n}.sh:*)" for n in ("git-add","git-commit","git-push","git-rm"))
json.dump(args, open(sys.argv[3], "w"))
print("scrub env in workflow:", w["jobs"]["claude"].get("env", {}))
PY
cp "$SCRIPT" $REPRO_DIR/script.json
python3 $T/mockapi.py $PORT $REPRO_DIR/script.json $REPRO_DIR/results.json & MP=$!
sleep 1
mapfile -t ARGS < <(python3 -c "import json,sys;print('\n'.join(json.load(open(sys.argv[1]))))" $REPRO_DIR/args.json)
cd $WS
env -i HOME=$H PATH=$T:/usr/local/bin:/usr/bin:/bin USER=runner TERM=dumb \
  ANTHROPIC_BASE_URL=http://127.0.0.1:$PORT ANTHROPIC_API_KEY=sk-ant-dummy-not-a-key \
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1 DISABLE_AUTOUPDATER=1 \
  NO_PROXY=127.0.0.1,localhost REPRO_DIR=$REPRO_DIR "$@" \
  timeout 120 /opt/claude-code/bin/claude -p "fixture" "${ARGS[@]}" --max-turns 12 \
   --output-format stream-json --verbose --debug-file $REPRO_DIR/debug.txt < /dev/null > $REPRO_DIR/stream.jsonl 2> $REPRO_DIR/stderr.txt
echo "exit=$?" > $REPRO_DIR/exit.txt
kill $MP 2>/dev/null
# Then run the production export script on what the session left behind.
mkdir -p $REPRO_DIR/patch
bash "$REPO/.github/claude-publish/export_patch.sh" $REPRO_DIR/patch "$(git rev-parse HEAD)" > $REPRO_DIR/export.txt 2>&1; echo "export_exit=$?" >> $REPRO_DIR/export.txt
