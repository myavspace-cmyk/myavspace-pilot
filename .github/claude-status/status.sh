#!/usr/bin/env bash
# Read-only automation status for ChatGPT (and the owner): what the Claude bridge would allow right now.
# Inputs (env): REPO, ISSUE, APPS, DAILY_LIMIT_RAW, COORDINATORS, ISSUES, RUN_ID, GH_TOKEN. Output: status JSON on stdout.
# Counting uses the SAME reservation filter as .github/workflows/claude.yml (bot-authored, github-actions app,
# "<!-- claude-reservation:v1 source=" marker, rolling 24 h by update time); claude-tests/status-tests.py checks parity.
set -euo pipefail
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
since=$(date -u -d '24 hours ago' +%Y-%m-%dT%H:%M:%SZ)
limit=$DAILY_LIMIT_RAW; [[ "$limit" =~ ^[0-9]+$ ]] || limit=6          # same fallback as the gate
errors=()

wf_state=$(gh api "repos/$REPO/actions/workflows/claude.yml" --jq '.state' 2>/dev/null) || { wf_state=unknown; errors+=("workflow"); }
# Reservation comments in the rolling window (the gate's exact filter), as compact JSON lines.
if res=$(gh api --paginate "repos/$REPO/issues/comments?since=$since&per_page=100" --jq '.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot"
      and (.performed_via_github_app.slug // "") == "github-actions") | select(.body | contains("<!-- claude-reservation:v1 source=")) |
      {at: .created_at, run: ((.body | capture("<!-- claude-reservation:v1 source=(?<s>[^ ]+) run=(?<r>[0-9]+) -->")) // {s: null, r: null})} |
      {reserved_at: .at, source: .run.s, run_id: (.run.r | if . then tonumber else null end)}' 2>/dev/null); then :; else res=""; errors+=("reservations"); fi
used=$(grep -c . <<<"$res" || true)
oldest=$(jq -rs 'map(.reserved_at) | sort | .[0] // empty' <<<"$res")
remaining=$(( limit > used ? limit - used : 0 ))
next_slot=""; [ "$used" -ge "$limit" ] && [ -n "$oldest" ] && next_slot=$(date -u -d "$oldest + 24 hours" +%Y-%m-%dT%H:%M:%SZ)
# Active reservations: reserved in the window and their run has not completed.
active="[]"
while read -r line; do
  [ -z "$line" ] && continue
  rid=$(jq -r '.run_id // empty' <<<"$line"); [ -z "$rid" ] && continue
  st=$(gh api "repos/$REPO/actions/runs/$rid" --jq '.status' 2>/dev/null) || { st=unknown; errors+=("run $rid"); }
  [ "$st" = completed ] || active=$(jq -c --argjson r "$line" --arg st "$st" '. + [$r + {run_status: $st}]' <<<"$active")
done <<<"$res"
inprog=$(gh api "repos/$REPO/actions/workflows/claude.yml/runs?status=in_progress&per_page=1" --jq '.total_count' 2>/dev/null) || { inprog=null; errors+=("in_progress"); }
queued=$(gh api "repos/$REPO/actions/workflows/claude.yml/runs?status=queued&per_page=1" --jq '.total_count' 2>/dev/null) || { queued=null; errors+=("queued"); }

jq -n --arg now "$now" --arg run "$RUN_ID" --arg repo "$REPO" --argjson issue "$ISSUE" \
  --arg apps_raw "$APPS" --arg limit_raw "$DAILY_LIMIT_RAW" --argjson limit "$limit" --arg coord_raw "$COORDINATORS" --arg issues_raw "$ISSUES" \
  --arg wf "$wf_state" --argjson used "$used" --argjson remaining "$remaining" --arg next "$next_slot" \
  --argjson active "$active" --arg inprog "$inprog" --arg queued "$queued" --arg errs "$(IFS=,; echo "${errors[*]-}")" '
  ($apps_raw | try fromjson catch null) as $apps |
  {
    schema: "myavspace.claude-status/v1", generated_at: $now, generated_by_run: ($run | tonumber), repository: $repo, issue: $issue,
    controls: {
      comment_apps: $apps, comment_apps_raw: $apps_raw,
      chatgpt_tasks_enabled: (($apps // []) | any(. == "chatgpt-codex-connector")),
      daily_task_limit: $limit, daily_task_limit_raw: $limit_raw,
      coordinators: ($coord_raw | try fromjson catch null), task_issues: ($issues_raw | try fromjson catch null)
    },
    workflow: {path: ".github/workflows/claude.yml", state: $wf},
    usage: {window_hours: 24, used: $used, limit: $limit, remaining: $remaining, next_slot_at: (if $next == "" then null else $next end)},
    runs: {in_progress: ($inprog | try tonumber catch null), queued: ($queued | try tonumber catch null)},
    active_reservations: $active,
    stopped: ($wf != "active" or $limit == 0 or ((($apps // []) | any(. == "chatgpt-codex-connector")) | not)),
    complete: ($errs == ""), errors: (if $errs == "" then [] else ($errs | split(",")) end)
  }
  | .dispatch_ok = (.complete and (.stopped | not) and .usage.remaining > 0)'
