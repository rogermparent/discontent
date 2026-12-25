#!/usr/bin/env bash
# The workstation editor as a systemd user service (epic 28, 28i), so sync runs
# whenever tourmaline is up instead of while a terminal stays open.
#
#     scripts/workstation-editor.sh install   write the env file (once) and the
#                                             unit, build, enable + start
#     scripts/workstation-editor.sh update    git pull --ff-only, pnpm install,
#                                             build beside the running editor,
#                                             then swap: it is away only for
#                                             the restart. A failed build never
#                                             touches it; one that doesn't
#                                             answer is swapped back
#     scripts/workstation-editor.sh restart | stop | status | logs
#     scripts/workstation-editor.sh uninstall disable and remove the unit
#
# It runs the checkout this script lives in — normally the main checkout —
# with `next start -H 0.0.0.0` on :3000 (the Pi's WORKSTATION_URL points
# there). `next start` reads the editor's own .env and .env.local
# (AUTH_SECRET, which Better Auth reads too since 47e) as before. Sign-in
# follows the Host header, so `tourmaline:3000`, its IP and `localhost` all
# work; no base URL is configured, and BETTER_AUTH_URL must stay unset.
#
# Its environment is ~/.config/recipe-deploy/workstation.env (mode 600),
# written by `install` when absent:
#   CONTENT_DIRECTORY   the content repository (~/Projects/recipe-content)
#   SETTINGS_DIRECTORY  the editor's settings (this checkout's editor/settings)
#   MIRROR_SYNC_TOKEN   D7's token for the Pi — the deploy config's PI_TOKEN
#   PORT                3000
# Optional, added by hand (then `restart`): RECIPE_NOTIFY_URL, an https
# ntfy-style URL told when a mirror needs you (epic 39, D5).
#
# The unit starts with your user session (default.target). To have it run at
# boot without a login: `loginctl enable-linger "$USER"` (a choice, not done
# here).
set -euo pipefail

usage() { sed -n '2,34p' "$0" | sed 's/^# \{0,1\}//'; }

UNIT=recipe-workstation.service
repo=$(cd "$(dirname "$0")/.." && pwd)
editor="$repo/websites/recipe-website/editor"
config_dir="$HOME/.config/recipe-deploy"
env_file="$config_dir/workstation.env"
unit_dir="$HOME/.config/systemd/user"
unit_file="$unit_dir/$UNIT"

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
die() { printf 'workstation-editor: %s\n' "$*" >&2; exit 1; }

port() { (. "$env_file" 2>/dev/null; echo "${PORT:-3000}"); }

healthy() {
  # `/api/health` reads nothing (47e); `/api/auth/providers` was Auth.js's
  # equivalent, kept so an older checkout still checks out healthy.
  local base="http://localhost:$(port)" url="" code=""
  for _ in $(seq 1 60); do
    for url in "$base/api/health" "$base/api/auth/providers"; do
      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$url" || true)
      [ "$code" = 200 ] && break 2
    done
    sleep 1
  done
  [ "$code" = 200 ] || {
    journalctl --user -u "$UNIT" -n 30 --no-pager || true
    note "not healthy: $url answered ${code:-nothing}"
    return 1
  }
  note "healthy: $url"
  sleep 2
  journalctl --user -u "$UNIT" --since "-2min" --no-pager -o cat |
    grep -E '\[instance\]|\[sync\]' | tail -3 | sed 's/^/   /' || true
}

health() { healthy || die "the editor does not answer on :$(port)"; }

# The commit a build is from (51e): `.next/BUILT_FROM` holds the sha the
# build started at, plus " dirty" when tracked files differed from it, so
# the curator-drive skill can tell a stale editor without guessing from
# mtimes. Written only after a build that succeeded.
#
# `next build` empties its directory before it writes, and the running editor
# reads `.next` as pages are asked for. So a build is made beside it, in
# `.next-update`, and the editor keeps answering until that one is whole:
# then it is stopped, the two directories change places and it starts again,
# a few seconds in all. The build it ran before waits in `.next-previous`
# until the new one has answered, and comes back if it never does.
next_dir="$editor/.next"
update_dir="$editor/.next-update" # next.config.mjs names it too
previous="$editor/.next-previous"

# Which commit the build in directory $1 is from, for a message.
built_from() {
  if [ -f "$1/BUILT_FROM" ]; then cut -c1-8 "$1/BUILT_FROM"; else echo "before"; fi
}

# `next dev`'s own directory stays in `.next`, whichever build is there.
carry_dev() {
  if [ -d "$1/dev" ] && [ ! -e "$2/dev" ]; then mv "$1/dev" "$2/dev"; fi
}

# An update killed outright can leave `.next` missing, or half a build from
# the days this script built in place, with the last good one set aside.
settle() {
  [ ! -f "$next_dir/BUILT_FROM" ] && [ -f "$previous/BUILT_FROM" ] || return 0
  note "putting back the build from $(built_from "$previous"), which a stopped update left aside"
  if [ -d "$next_dir" ]; then
    carry_dev "$next_dir" "$previous"
    rm -rf "$next_dir"
  fi
  mv "$previous" "$next_dir"
  # Not one stopped on purpose (`inactive`), nor a first install's.
  case "$(systemctl --user is-active "$UNIT" || true)" in
    active | activating | failed) systemctl --user restart "$UNIT" ;;
  esac
}

# The build's own cache moves over to the next build. What the running editor
# keeps there (`fetch-cache`, `images`) stays with it.
take_build_cache() {
  mkdir -p "$update_dir/cache"
  rm -f "$update_dir/BUILT_FROM"
  # An update that failed left its cache here, and it is the newer one.
  [ -z "$(ls -A "$update_dir/cache")" ] || return 0
  [ -d "$next_dir/cache" ] || return 0
  find "$next_dir/cache" -mindepth 1 -maxdepth 1 \
    ! -name fetch-cache ! -name images \
    -exec mv -t "$update_dir/cache" {} +
}

# The build points this (gitignored) file at its own directory.
point_types_at_next() {
  [ ! -f "$editor/next-env.d.ts" ] ||
    sed -i 's#"\./\.next-update/#"./.next/#' "$editor/next-env.d.ts"
}

build_stopped() {
  local code=$?
  trap - EXIT INT TERM HUP
  [ "$code" != 0 ] || code=1
  point_types_at_next
  if [ -d "$next_dir" ]; then
    note "the build did not finish; the editor stays on the one from $(built_from "$next_dir")"
  else
    note "the build did not finish, and there is no earlier one"
  fi
  exit "$code"
}

build() {
  step "Build ($repo)"
  local sha dirty=""
  sha=$(git -C "$repo" rev-parse HEAD)
  [ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ] || dirty=" dirty"
  settle
  # Once a week pnpm also deletes the packages nothing in the lockfile names
  # any more. Not now: the running editor, and going back to it, may need the
  # ones this update replaces. `tidy_packages` does it afterwards.
  (cd "$repo" && pnpm install --frozen-lockfile --config.modules-cache-max-age=5256000)
  take_build_cache
  trap build_stopped EXIT
  # Trapped, a signal waits for the build itself to end, so the next update
  # never starts beside one that is still writing.
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP
  (cd "$repo" && RECIPE_EDITOR_UPDATE_BUILD=1 pnpm --filter recipe-editor build)
  # What the build read of the content is as old as the build's start, and the
  # editor has been taking edits since.
  rm -rf "$update_dir/cache/fetch-cache"
  point_types_at_next
  printf '%s%s\n' "$sha" "$dirty" > "$update_dir/BUILT_FROM"
  trap - EXIT INT TERM HUP
  note "built from ${sha:0:8}${dirty}"
}

# A page's stylesheet, besides `/api/health`: a build whose files the server
# can't find still answers that one.
styled() {
  local base css
  base="http://localhost:$(port)"
  css=$(curl -s --max-time 10 "$base/login" | grep -oE '/_next/static/[^"?]+\.css' | head -1 || true)
  [ -n "$css" ] || return 0
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base$css" || true)" = 200 ] || {
    note "the page's stylesheet does not load: $css"
    return 1
  }
}

# Put the finished build in place of the running one and start on it.
swap() {
  step "Swap in the new build"
  # Seconds, and half done is a stopped editor: see it through.
  trap '' INT TERM HUP
  trap 'swap_failed' EXIT
  rm -rf "$previous"
  systemctl --user stop "$UNIT"
  if [ -d "$next_dir" ]; then
    carry_dev "$next_dir" "$update_dir"
    mv "$next_dir" "$previous"
  fi
  mv "$update_dir" "$next_dir"
  systemctl --user start "$UNIT"
  healthy
  styled
  trap - EXIT INT TERM HUP
  rm -rf "$previous"
  note "running the build from $(built_from "$next_dir")"
}

swap_failed() {
  trap - EXIT
  if [ ! -d "$previous" ]; then
    # Nothing was moved, or this is the first build there is.
    [ ! -d "$next_dir" ] || systemctl --user start "$UNIT" || true
    die "the new build did not start"
  fi
  note "the new build does not answer; going back to the one from $(built_from "$previous")"
  systemctl --user stop "$UNIT" || true
  if [ -d "$next_dir" ]; then
    carry_dev "$next_dir" "$previous"
    # Aside, for its build cache and for a look at what is wrong with it.
    rm -rf "$update_dir"
    mv "$next_dir" "$update_dir"
    rm -f "$update_dir/BUILT_FROM"
  fi
  mv "$previous" "$next_dir"
  systemctl --user start "$UNIT" || true
  health
  die "the update was not installed; the editor is back on the build from $(built_from "$next_dir")"
}

# The weekly clean-up `build` put off. Never a reason to fail an update.
tidy_packages() {
  (cd "$repo" && pnpm install --frozen-lockfile --offline > /dev/null 2>&1) ||
    note "old packages were left in place (pnpm install --offline failed)"
}

write_env() {
  if [ -f "$env_file" ]; then
    note "keeping $env_file"
    return
  fi
  mkdir -p "$config_dir"
  local token=""
  if [ -r "$config_dir/uraninite.env" ]; then
    # shellcheck disable=SC1091
    token=$(. "$config_dir/uraninite.env"; echo "${PI_TOKEN:-}")
  fi
  umask 077
  {
    echo "CONTENT_DIRECTORY=$HOME/Projects/recipe-content"
    echo "SETTINGS_DIRECTORY=$editor/settings"
    echo "MIRROR_SYNC_TOKEN=$token"
    echo "PORT=3000"
  } > "$env_file"
  chmod 600 "$env_file"
  note "wrote $env_file${token:+ (MIRROR_SYNC_TOKEN from uraninite.env)}"
  [ -n "$token" ] || note "MIRROR_SYNC_TOKEN is empty: set it there, or site settings are never sent (D7)"
}

write_unit() {
  local node
  node=$(command -v node) || die "node is not on PATH"
  mkdir -p "$unit_dir"
  cat > "$unit_file" <<EOF
[Unit]
Description=Recipe editor (workstation; syncs the mirrors)
Documentation=file://$repo/websites/recipe-website/docs/agent-epic-28.md
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$editor
EnvironmentFile=$env_file
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
# git, git-annex, ssh and notify-send come from this PATH (the one install ran with).
Environment=PATH=$PATH
# node directly, not pnpm: pnpm swallows SIGTERM (see deploy/editor.Dockerfile).
ExecStart=$node node_modules/next/dist/bin/next start -H 0.0.0.0 -p \${PORT}
Restart=on-failure
RestartSec=5
TimeoutStopSec=20

[Install]
WantedBy=default.target
EOF
  note "wrote $unit_file"
}

port_free() {
  ! ss -ltn | grep -q ":$(port) "
}

cmd=${1:-}
case "$cmd" in
  install)
    step "Environment"
    write_env
    step "Unit"
    write_unit
    systemctl --user daemon-reload
    # Always: a checkout's .next can be from an older commit than its source.
    build
    if ! systemctl --user is-active --quiet "$UNIT" && ! port_free; then
      die ":$(port) is taken by another process — stop the editor running there first"
    fi
    systemctl --user enable "$UNIT"
    swap
    ;;
  update)
    step "Pull ($repo)"
    [ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ] || die "$repo has uncommitted changes"
    git -C "$repo" pull --ff-only
    # The pull may have brought a newer copy of this script: go on with that.
    exec bash "$repo/scripts/workstation-editor.sh" pulled
    ;;
  pulled) # `update`, after its pull
    build
    swap
    tidy_packages
    ;;
  restart)
    settle
    systemctl --user restart "$UNIT"
    health
    ;;
  stop) systemctl --user stop "$UNIT" ;;
  status) systemctl --user status "$UNIT" --no-pager ;;
  logs) journalctl --user -u "$UNIT" -f -o cat ;;
  uninstall)
    systemctl --user disable --now "$UNIT" || true
    rm -f "$unit_file"
    systemctl --user daemon-reload
    note "removed $unit_file (kept $env_file)"
    ;;
  -h | --help) usage ;;
  *) usage >&2; exit 2 ;;
esac
