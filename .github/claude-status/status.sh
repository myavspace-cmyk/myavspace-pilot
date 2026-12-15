#!/usr/bin/env bash
# Read-only automation status for ChatGPT (and the owner): what the Claude bridge would allow right now.
# Inputs (env): REPO, ISSUE, APPS, DAILY_LIMIT_RAW, COORDINATORS, ISSUES, DISPATCH_LOGIN, RUN_ID, RUN_ATTEMPT, HEAD_SHA, GH_TOKEN.
# Output: status JSON on stdout. dispatch_ok is true only when everything is known, valid and idle (fail closed).
# Counting uses the SAME reservation filter as .github/workflows/claude.yml (bot-authored, github-actions app,
# "<!-- claude-reservation:v1 source=" marker, rolling 24 h by update time); claude-tests/status-tests.py checks parity.
set -euo pipefail
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
since=$(date -u -d '24 hours ago' +%Y-%m-%dT%H:%M:%SZ)
# Limit: the gate accepts any digits and falls back to 6 otherwise. Here: at most 3 digits, parsed as decimal
# (leading zeros are not octal), and valid only from 0 to 6 (AUTONOMY.md amendment 1: never above 6). Anything else
# is reported as invalid configuration (no dispatch) and counted as the gate would, capped at 6.
limit_valid=false
if [[ "$DAILY_LIMIT_RAW" =~ ^[0-9]{1,3}$ ]]; then
  limit=$((10#$DAILY_LIMIT_RAW)); [ "$limit" -le 6 ] && limit_valid=true; [ "$limit" -gt 6 ] && limit=6
elif [[ "$DAILY_LIMIT_RAW" =~ ^[0-9]+$ ]]; then limit=6            # oversized: never trusted, never overflows
else limit=6; fi
errors=()

wf_state=$(gh api "repos/$REPO/actions/workflows/claude.yml" --jq '.state' 2>/dev/null) || { wf_state=unknown; errors+=("workflow"); }
# Reservation comments in the rolling window (the gate's exact filter), as compact JSON lines.
if res=$(gh api --paginate "repos/$REPO/issues/comments?since=$since&per_page=100" --jq '.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot"
      and (.performed_via_github_app.slug // "") == "github-actions") | select(.body | contains("<!-- claude-reservation:v1 source=")) |
      {at: .created_at, run: ((.body | capture("<!-- claude-reservation:v1 source=(?<s>[^ ]+) run=(?<r>[0-9]+) -->")) // {s: null, r: null})} |
      {reserved_at: .at, source: .run.s, run_id: (.run.r | if . then tonumber else null end)}' 2>/dev/null); then :; else res=""; errors+=("reservations"); fi
used=$(grep -c . <<<"$res" || true)
remaining=$(( limit > used ? limit - used : 0 ))
# A slot frees when enough reservations age out to bring usage below the limit: after the (used - limit + 1)-th oldest
# one expires (also when the owner lowered the limit below current usage). Limit 0 never frees a slot (stopped).
next_slot=""
if [ "$used" -ge "$limit" ] && [ "$limit" -gt 0 ]; then
  nth=$(jq -rs --argjson i "$(( used - limit ))" 'map(.reserved_at) | sort | .[$i] // empty' <<<"$res")
  [ -n "$nth" ] && next_slot=$(date -u -d "$nth + 24 hours" +%Y-%m-%dT%H:%M:%SZ)
fi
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

jq -n --arg now "$now" --arg run "$RUN_ID" --arg attempt "${RUN_ATTEMPT:-1}" --arg head "$HEAD_SHA" --arg repo "$REPO" --argjson issue "$ISSUE" --arg login "$DISPATCH_LOGIN" \
  --arg apps_raw "$APPS" --argjson limit_valid "$limit_valid" --argjson limit "$limit" --arg coord_raw "$COORDINATORS" --arg issues_raw "$ISSUES" \
  --arg wf "$wf_state" --argjson used "$used" --argjson remaining "$remaining" --arg next "$next_slot" \
  --argjson active "$active" --arg inprog "$inprog" --arg queued "$queued" --arg errs "$(IFS=,; echo "${errors[*]-}")" '
  ($apps_raw | try fromjson catch null) as $apps |
  ($coord_raw | try fromjson catch null) as $coord |
  ($issues_raw | try fromjson catch null) as $issues |
  # Configuration must be well-formed and must authorise the intended dispatch identity on this issue; otherwise fail
  # closed. (The gate itself fails on malformed JSON and silently falls back to 6 for a malformed limit.)
  ([ (if ($apps | type) == "array" and ($apps | all(type == "string")) then empty else "CLAUDE_COMMENT_APPS is not a JSON array of strings" end),
     (if ($coord | type) == "array" and ($coord | all(type == "string")) then empty else "CLAUDE_COORDINATORS is not a JSON array of strings" end),
     (if ($coord | type) == "array" and ($coord | any(. == $login)) then empty else "CLAUDE_COORDINATORS does not include the dispatch identity " + $login end),
     (if ($issues | type) == "array" and ($issues | all(type == "number")) then empty else "CLAUDE_TASK_ISSUES is not a JSON array of numbers" end),
     (if ($issues | type) == "array" and ($issues | any(. == $issue)) then empty else "CLAUDE_TASK_ISSUES does not include issue " + ($issue | tostring) end),
     (if $limit_valid then empty else "CLAUDE_DAILY_TASK_LIMIT is not a whole number from 0 to 6" end)
   ]) as $config_errors |
  ($inprog | try tonumber catch null) as $ip | ($queued | try tonumber catch null) as $qu |
  {
    schema: "myavspace.claude-status/v1", generated_at: $now, generated_by_run: ($run | tonumber), run_attempt: ($attempt | tonumber),
    status_workflow: ".github/workflows/claude-status.yml", head_sha: $head, repository: $repo, issue: $issue,
    # Only what dispatch needs; raw configuration values are not published.
    controls: {
      chatgpt_tasks_enabled: ((if ($apps | type) == "array" then $apps else [] end) | any(. == "chatgpt-codex-connector")),
      daily_task_limit: $limit, daily_task_limit_valid: $limit_valid,
      dispatch_identity: $login,
      dispatch_identity_is_coordinator: (($coord | type) == "array" and ($coord | any(. == $login))),
      issue_is_task_issue: (($issues | type) == "array" and ($issues | any(. == $issue))),
      config_valid: ($config_errors | length == 0), config_errors: $config_errors
    },
    workflow: {path: ".github/workflows/claude.yml", state: $wf},
    usage: {window_hours: 24, used: $used, limit: $limit, remaining: $remaining, next_slot_at: (if $next == "" then null else $next end)},
    runs: {in_progress: $ip, queued: $qu},
    active_reservations: $active,
    idle: (($active | length) == 0 and $ip == 0 and $qu == 0),
    stopped: ($wf != "active" or $limit == 0 or ((if ($apps | type) == "array" then $apps else [] end) | any(. == "chatgpt-codex-connector") | not)),
    complete: ($errs == ""), errors: (if $errs == "" then [] else ($errs | split(",")) end)
  }
  | .dispatch_ok = (.complete and .controls.config_valid and (.stopped | not) and .idle and .usage.remaining > 0)'
