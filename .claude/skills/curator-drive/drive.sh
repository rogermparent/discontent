#!/usr/bin/env bash
# Claude Code drives the editor's curator (epic 51, 51e): the HTTP calls the
# curator-drive skill makes, with the token kept off argv and out of output.
#
#   drive.sh check                     editor up? token works? code current?
#   drive.sh gpu                       VRAM in use and who holds it
#   drive.sh start <intent> <ask…>     POST /api/agent, writes held (local model);
#                                      <ask> "-" reads it from stdin (57a: one
#                                      ask per line, each line its own part)
#   drive.sh start-claude <intent> <ask…>   the same on Claude (only when asked)
#   drive.sh wait <run>                follow the run until it ends; its outcome
#   drive.sh answer <run>              the answer, intent and plan outcome
#   drive.sh review <run>              the held writes, one line each
#   drive.sh approve <run> <call>…     apply those held calls (REAL WRITES); an
#                                      import is waited for here, not queued
#                                      as /curator's Import queues it (62k)
#   drive.sh retry <run> <call>…       retry imports that failed: on a taken
#                                      slug saved at their retrySlug, any other
#                                      failure as held (62k) (REAL WRITES)
#   drive.sh suffix <run> <call>…      import pending ones whose slug is taken
#                                      at their offerSlug (REAL WRITES)
#   drive.sh note <run> <verdict> <text-file> [case,…]
#   drive.sh notes <run>               the run's review notes
#   drive.sh next-case                 the next free id in curator-cases.json
#
# The editor: RECIPE_API_URL, else http://localhost:<PORT> from the
# workstation's env file (3000). The token: RECIPE_API_TOKEN, else the main
# checkout's websites/recipe-website/editor/.env. Read by name, never
# sourced, never printed.
set -euo pipefail

die() { printf 'drive.sh: %s\n' "$*" >&2; exit 1; }
command -v jq >/dev/null || die "needs jq"
command -v curl >/dev/null || die "needs curl"

# The main checkout (the workstation runs from it), even from a worktree.
here=$(cd "$(dirname "$0")" && pwd)
common=$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)
MAIN=$(dirname "$common")
EDITOR_DIR="$MAIN/websites/recipe-website/editor"
# The case file of this checkout (a worktree adds its cases to its own).
TOP=$(git -C "$here" rev-parse --show-toplevel)
CASES="$TOP/websites/recipe-website/editor/scripts/curator-cases.json"

env_value() { # env_value <file> <NAME>: the last NAME=… line, quotes stripped
  [ -f "$1" ] || return 0
  sed -n "s/^[[:space:]]*$2=//p" "$1" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

port=$(env_value "$HOME/.config/recipe-deploy/workstation.env" PORT)
BASE=${RECIPE_API_URL:-http://localhost:${port:-3000}}
BASE=${BASE%/}
TOKEN=${RECIPE_API_TOKEN:-$(env_value "$EDITOR_DIR/.env" RECIPE_API_TOKEN)}

api() { # api <METHOD> <path> [json-body]: the body on stdout; fails on >= 400
  local method=$1 path=$2 body=${3:-} out status
  out=$(mktemp)
  local args=(-sS -o "$out" -w '%{http_code}' -X "$method" "$BASE$path"
    -H 'accept: application/json')
  [ -n "$body" ] && args+=(-H 'content-type: application/json' --data-binary "$body")
  if [ -n "$TOKEN" ]; then
    status=$(curl "${args[@]}" -H @<(printf 'Authorization: Bearer %s\n' "$TOKEN")) || {
      rm -f "$out"; die "no answer from $BASE"; }
  else
    status=$(curl "${args[@]}") || { rm -f "$out"; die "no answer from $BASE"; }
  fi
  if [ "$status" -ge 400 ]; then
    # 53e: say why, from the route's {error: {code, message, issues}} — a
    # note with markup answered only "400" before. Nothing on stdout, so a
    # caller's jq never prints a body of nulls.
    local why
    why=$(jq -r 'def issues: (.error.issues // []) | map("\(.path): \(.message)");
      if (.error | type) == "object" then
        ([([.error.code, .error.message] | map(select(. != null and . != "")) | join(": "))] + issues
          | map(select(. != "")) | join(" — "))
      elif (.error | type) == "string" then .error
      else empty end' "$out" 2>/dev/null || true)
    rm -f "$out"
    die "$method $path answered $status${why:+: $why}"
  fi
  cat "$out"; rm -f "$out"
}

check() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/api/health" || true)
  [ "$code" = 200 ] || die "the editor at $BASE is not up (health: ${code:-nothing}). The workstation: systemctl --user status recipe-workstation.service"
  echo "editor: up at $BASE"
  [ -n "$TOKEN" ] || die "no RECIPE_API_TOKEN (environment or $EDITOR_DIR/.env)"
  api GET "/api/agent?limit=1" >/dev/null || die "the token was refused"
  echo "token: accepted (a write token is needed to approve and to note)"

  # Does the running editor have 51e? Its route answers JSON for a run it
  # doesn't know; an older editor answers Next's HTML 404 page.
  local probe
  probe=$(curl -s --max-time 5 "$BASE/api/agent/00000000000000000000000000/note" \
    -H @<(printf 'Authorization: Bearer %s\n' "$TOKEN") || true)
  if printf '%s' "$probe" | jq -e '.error.code' >/dev/null 2>&1; then
    echo "code: has review notes (51e)"
  else
    echo "STALE: the editor predates review notes (51e). Ask Roger, or run: pnpm workstation update (from $MAIN)"
  fi

  build_check
}

# The workstation runs the main checkout's build. `pnpm workstation update`
# stamps the commit it built in .next/BUILT_FROM (51e): compare it with the
# checkout's HEAD and origin/main, and the build's time with the service's
# start. No stamp is an older build: never read as fresh.
build_check() {
  # DRIVE_STAMP_FILE: another stamp, for a dry check of this logic.
  local stamp_file=${DRIVE_STAMP_FILE:-$EDITOR_DIR/.next/BUILT_FROM}
  local head remote built dirty started
  head=$(git -C "$MAIN" rev-parse HEAD)
  remote=$(git -C "$MAIN" ls-remote origin refs/heads/main 2>/dev/null | cut -f1 || true)
  echo "main checkout: ${head:0:8}${remote:+, origin/main ${remote:0:8}}"
  if [ ! -f "$stamp_file" ]; then
    echo "STALE?: can't tell which commit the editor was built from (no $stamp_file): run pnpm workstation update"
    return
  fi
  read -r built dirty < "$stamp_file" || true
  if [ "$built" != "$head" ]; then
    echo "STALE: built from ${built:0:8}, the checkout is at ${head:0:8}: pnpm workstation update"
  elif [ -n "$dirty" ]; then
    echo "STALE?: built from ${built:0:8} with uncommitted changes: pnpm workstation update once they are committed"
  elif [ -n "$remote" ] && [ "$remote" != "$head" ]; then
    echo "STALE: built from ${built:0:8}, origin/main is ${remote:0:8}: pnpm workstation update pulls it"
  else
    echo "build: from ${built:0:8}, which is HEAD and origin/main"
  fi
  started=$(systemctl --user show recipe-workstation.service -p ActiveEnterTimestamp --value 2>/dev/null || true)
  if [ -n "$started" ] && [ "$(date -d "$started" +%s)" -lt "$(stat -c %Y "$stamp_file")" ]; then
    echo "STALE: built since the editor started: pnpm workstation restart"
  fi
}

# The AMD card's VRAM (no nvidia-smi here), parakeet, and Ollama's models.
# 53f: Ollama's own loaded models (its /api/ps `size_vram`; one stays
# resident ~10 min after a run) are not another user: what counts against
# the 2048 MiB is the VRAM *besides* them. Still BUSY while parakeet-cli is
# transcribing, or when that unexplained VRAM is 2048 MiB or more. Reports
# only: never stops or pauses anything.
gpu() {
  local file used=""
  # DRIVE_VRAM_FILE: another reading, for a dry check of this logic.
  for file in ${DRIVE_VRAM_FILE:-/sys/class/drm/card*/device/mem_info_vram_used}; do
    [ -r "$file" ] && used=$(( $(cat "$file") / 1024 / 1024 )) && break
  done
  [ -n "$used" ] || die "no VRAM reading under /sys/class/drm"

  # Ollama: RECIPE_LLM_URL (the curator's), else the main checkout's
  # editor/.env, else its default port. Not Ollama, or down: no models.
  local llm ps held=0 models=""
  llm=${RECIPE_LLM_URL:-$(env_value "$EDITOR_DIR/.env" RECIPE_LLM_URL)}
  llm=${llm:-http://127.0.0.1:11434}
  ps=$(curl -s --max-time 3 "${llm%/}/api/ps" 2>/dev/null || true)
  if printf '%s' "$ps" | jq -e '.models | type == "array"' >/dev/null 2>&1; then
    held=$(printf '%s' "$ps" | jq '[.models[] | (.size_vram // 0)] | add // 0 | . / 1048576 | floor')
    models=$(printf '%s' "$ps" | jq -r '[.models[] | select((.size_vram // 0) > 0)
      | "\(.name) \((.size_vram / 1048576) | floor) MiB"] | join(", ")')
  fi
  local other=$(( used - held )) besides=""
  [ "$other" -ge 0 ] || other=0
  [ -z "$models" ] || besides=" besides Ollama's ($models)"

  if pgrep -x parakeet-cli >/dev/null; then
    echo "VRAM in use: ${used} MiB — BUSY: parakeet-cli is transcribing (Roger's lane: ask him; never pause it yourself)"
  elif [ "$other" -ge 2048 ]; then
    echo "VRAM in use: ${used} MiB — BUSY: ${other} MiB${besides} (a local run wants under 2048 in use)"
  elif [ -n "$models" ]; then
    echo "VRAM in use: ${used} MiB — free for a local run (Ollama holds ${models}; ${other} MiB besides)"
  else
    echo "VRAM in use: ${used} MiB — free enough for a local run"
  fi
}

start() { # start <model|""> <intent> <ask…|->
  local model=$1 intent=$2; shift 2
  [ $# -gt 0 ] || die "start needs an ask"
  # 57a: one ask per line. "-" reads the ask from stdin, lines kept; one
  # quoted argument keeps its newlines too ($'…\n…'). Words given as
  # several arguments are joined with spaces: one line.
  local prompt="$*"
  if [ "$#" -eq 1 ] && [ "$1" = - ]; then
    prompt=$(cat)
    [ -n "${prompt//[[:space:]]/}" ] || die "no ask arrived on stdin"
  fi
  local body
  body=$(jq -nc --arg prompt "$prompt" --arg intent "$intent" --arg model "$model" \
    '{prompt: $prompt, intent: $intent, hold: true} + (if $model == "" then {} else {model: $model} end)')
  api POST /api/agent "$body" | jq '{job, intent, intentPending}'
}

wait_run() { # wait <run>: poll until it ends (25 min at most)
  local id=$1 from=0 tfrom=0 view deadline
  deadline=$(( $(date +%s) + 1500 ))
  while :; do
    view=$(api GET "/api/agent/$id?from=$from&transcriptFrom=$tfrom")
    from=$(printf '%s' "$view" | jq '.next')
    tfrom=$(printf '%s' "$view" | jq '.transcriptNext')
    if [ "$(printf '%s' "$view" | jq '.live')" = false ] &&
       [ "$(printf '%s' "$view" | jq '.transcriptMore // false')" = false ]; then
      printf '%s' "$view" | jq '{job, status: .meta.status, stopReason: .meta.result.stopReason,
        error: .meta.result.error, intent: .meta.result.intent, turns: .meta.result.turns,
        model: .meta.result.model, durationMs: .meta.result.durationMs}'
      return
    fi
    [ "$(date +%s)" -lt "$deadline" ] || die "run $id still working after 25 min: drive.sh wait $id again, or POST /api/jobs/$id/cancel"
    sleep 5
  done
}

answer() {
  api GET "/api/agent/$1?from=999999999&transcriptFrom=999999999" |
    jq -r '"intent: \(.meta.result.intent // "none" | tostring)\n\n\(.meta.result.text // "(no answer)")\n\noutcome:\n\(.meta.result.outcome // {} | tostring)",
      # 53f: every web search returned nothing — not "you have them all".
      (.meta.result.outcome // {} | select(.searchDown == true)
        | "\nSEARCH DOWN: every web search returned nothing" +
          (if (.unresponsive // []) | length > 0
           then "; engines down: " + ([.unresponsive[] | .engine + (if .reason then " (\(.reason))" else "" end)] | join(", "))
           else "" end) +
          ". A miss of the search service, not the curator: rerun later.")'
}

review() {
  api GET "/api/agent/$1/review" | jq -r '
    "pending \(.pending), live \(.live)",
    (.calls[] | "\(.id)  \(.state)  \(.tool)  \(.phrase)" +
      (if .held.slug then "  → \(.held.slug)" else "" end) +
      (if .held.name then "  “\(.held.name)”" else "" end) +
      (if (.input.url // null) then "  \(.input.url)" else "" end) +
      (if ((.input.tags // []) | length) > 0 then "  [tags \(.input.tags | join(", "))" + (if .held.tagsFromAsk then ", from the ask" else "" end) + (if ((.held.tagNotes // []) | length) > 0 then "; " + (.held.tagNotes | join("; ")) else "" end) + "]" else "" end) +
      (if .auto then "  [applied by the curator: preferred source \(.auto.site)" + (if .commit then ", commit \(.commit[0:8])" else "" end) + "]" else "" end) +
      (if .renamedFrom then "  [saved as \(.appliedSlug // "?"): \(.renamedFrom) was taken]" else "" end) +
      (if .error then "  (\(.error))" else "" end) +
      (if .retrySlug then "  [retry saves it as \(.retrySlug)]" else "" end) +
      (if .offerSlug then "  [taken by \(if .taken.pick then "another pick: " else "your " end)\(.taken.name // "?"): suffix saves it as \(.offerSlug)]" else "" end) +
      (if .recipes then "\n    recipes: " + ([.recipes[] | .slug + (if .alreadyTagged then " (already)" elif .missing then " (not yet a recipe)" else "" end)] | join(", ")) else "" end))'
}

approve() { # approve <run> <call>…: apply exactly these; the rest stay pending
  local id=$1; shift
  [ $# -gt 0 ] || die "approve needs call ids (drive.sh review $id lists them)"
  local body
  body=$(printf '%s\n' "$@" | jq -Rnc '{decisions: [inputs | select(length > 0) | {call: ., apply: true}]}')
  api POST "/api/agent/$id/review" "$body" | jq -r '
    "pending \(.pending)",
    (.calls[] | "\(.id)  \(.state)  \(.phrase)" + (if .error then "  (\(.error))" else "" end))'
}

retry() { # retry <run> <call>…: a failed slug_conflict import, at its retrySlug
  local id=$1; shift
  [ $# -gt 0 ] || die "retry needs call ids (drive.sh review $id lists them)"
  local body
  body=$(printf '%s\n' "$@" | jq -Rnc '{decisions: [inputs | select(length > 0) | {call: ., apply: true, retry: true}]}')
  api POST "/api/agent/$id/review" "$body" | jq -r '
    "pending \(.pending)",
    (.calls[] | "\(.id)  \(.state)  \(.phrase)" + (if .appliedSlug then "  → \(.appliedSlug)" else "" end) + (if .error then "  (\(.error))" else "" end))'
}

suffix() { # suffix <run> <call>…: a pending import whose slug is taken, at its offerSlug
  local id=$1; shift
  [ $# -gt 0 ] || die "suffix needs call ids (drive.sh review $id lists them)"
  local body
  body=$(printf '%s\n' "$@" | jq -Rnc '{decisions: [inputs | select(length > 0) | {call: ., apply: true, suffix: true}]}')
  api POST "/api/agent/$id/review" "$body" | jq -r '
    "pending \(.pending)",
    (.calls[] | "\(.id)  \(.state)  \(.phrase)" + (if .appliedSlug then "  → \(.appliedSlug)" else "" end) + (if .error then "  (\(.error))" else "" end))'
}

note() { # note <run> <verdict> <text-file> [case,…]
  local id=$1 verdict=$2 file=$3 cases=${4:-}
  [ -f "$file" ] || die "no note file $file"
  local body
  body=$(jq -nc --arg verdict "$verdict" --rawfile text "$file" --arg cases "$cases" \
    '{verdict: $verdict, text: $text} + (if $cases == "" then {} else {cases: ($cases | split(",") | map(select(length > 0)))} end)')
  api POST "/api/agent/$id/note" "$body" | jq '{job, note}'
}

notes() { api GET "/api/agent/$1/note" | jq '.notes'; }

next_case() {
  jq -r '[.cases[].id] as $taken
    | ([("abcdefghijklmnopqrstuvwxyz" | split(""))[] | select(. as $c | ($taken + ["a","b","c","d"]) | index($c) | not)] | first)
      // "case-\($taken | length + 1)"' "$CASES"
}

cmd=${1:-}; [ -n "$cmd" ] || { sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
shift
case "$cmd" in
  check) check ;;
  gpu) gpu ;;
  start) [ $# -ge 2 ] || die "start <intent> <ask…>"; start "" "$@" ;;
  start-claude) [ $# -ge 2 ] || die "start-claude <intent> <ask…>"; start claude "$@" ;;
  wait) wait_run "${1:?run id}" ;;
  answer) answer "${1:?run id}" ;;
  review) review "${1:?run id}" ;;
  approve) approve "$@" ;;
  retry) retry "$@" ;;
  suffix) suffix "$@" ;;
  note) [ $# -ge 3 ] || die "note <run> <verdict> <text-file> [case,…]"; note "$@" ;;
  notes) notes "${1:?run id}" ;;
  next-case) next_case ;;
  *) die "unknown command $cmd (drive.sh with no command lists them)" ;;
esac
