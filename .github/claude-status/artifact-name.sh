#!/usr/bin/env bash
# Prints the status artifact NAME, which itself carries every dispatch-critical field, so a reader that can list a
# run's artifacts (but not download them) gets the answer from GitHub's own artifact metadata. Only [A-Za-z0-9_.-].
#   claude-status-v1_run-<id>_att-<n>_at-<YYYYMMDDTHHMMSSZ>_lim-<0-6>_used-<n>_rem-<n>_idle-<0|1>_cfg-<0|1>_cmp-<0|1>_stop-<0|1>_ok-<0|1>
set -euo pipefail
jq -r 'def b: if . == true then "1" else "0" end;
  "claude-status-v1_run-\(.generated_by_run)_att-\(.run_attempt)_at-\(.generated_at | gsub("[-:]"; ""))"
  + "_lim-\(.usage.limit)_used-\(.usage.used)_rem-\(.usage.remaining)"
  + "_idle-\(.idle | b)_cfg-\(.controls.config_valid | b)_cmp-\(.complete | b)_stop-\(.stopped | b)_ok-\(.dispatch_ok | b)"' "$1" \
  | grep -E '^claude-status-v1_run-[0-9]+_att-[0-9]+_at-[0-9]{8}T[0-9]{6}Z_lim-[0-6]_used-[0-9]+_rem-[0-6]_idle-[01]_cfg-[01]_cmp-[01]_stop-[01]_ok-[01]$'
