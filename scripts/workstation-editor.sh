#!/usr/bin/env bash
# The workstation editor as a systemd user service (epic 28, 28i), so sync runs
# whenever tourmaline is up instead of while a terminal stays open.
#
#     scripts/workstation-editor.sh install   write the env file (once) and the
#                                             unit, build, enable + start
#     scripts/workstation-editor.sh update    git pull --ff-only, pnpm install,
#                                             build, restart, health-check; a
#                                             failed build goes back to the
#                                             last good one
#     scripts/workstation-editor.sh restart | stop | status | logs
#     scripts/workstation-editor.sh uninstall disable and remove the unit
#     scripts/workstation-editor.sh save-check  save a recipe with this build,
#                                             on a copy (docs/save-check.md)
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

usage() { sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; }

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

health() {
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
    die "not healthy: $url answered ${code:-nothing}"
  }
  note "healthy: $url"
  sleep 2
  journalctl --user -u "$UNIT" --since "-2min" --no-pager -o cat |
    grep -E '\[instance\]|\[sync\]' | tail -3 | sed 's/^/   /' || true
}

# The commit a build is from (51e): `.next/BUILT_FROM` holds the sha the
# build started at, plus " dirty" when tracked files differed from it, so
# the curator-drive skill can tell a stale editor without guessing from
# mtimes. Written only after a build that succeeded.
stamp_file="$editor/.next/BUILT_FROM"

# `next build` empties `.next` before it writes the new one, under the running
# editor. So the finished build there is copied aside first, and a build that
# fails or is stopped puts it back and starts the editor on it again. Without
# `cache` (kept by Next, and most of the size) and `dev` (`next dev`'s own).
next_dir="$editor/.next"
previous="$editor/.next-previous"

keep_previous() {
  # No stamp: what is there is not a finished build. Keep the copy from the
  # last one that was, if a stopped update (a kill, a power cut) left it.
  [ -f "$stamp_file" ] || return 0
  rm -rf "$previous.part"
  mkdir "$previous.part"
  find "$next_dir" -mindepth 1 -maxdepth 1 ! -name cache ! -name dev \
    -exec cp -a --reflink=auto -t "$previous.part" {} +
  rm -rf "$previous"
  mv "$previous.part" "$previous"
}

restore_previous() {
  [ -f "$previous/BUILT_FROM" ] || return 1
  mkdir -p "$next_dir"
  find "$next_dir" -mindepth 1 -maxdepth 1 ! -name cache ! -name dev \
    -exec rm -rf {} +
  # The stamp last: it says the build under it is whole.
  find "$previous" -mindepth 1 -maxdepth 1 ! -name BUILT_FROM \
    -exec mv -t "$next_dir" {} +
  mv "$previous/BUILT_FROM" "$stamp_file"
  rmdir "$previous"
}

# Whether a recipe saves with the build in `.next`, on a temporary copy
# (docs/save-check.md): it reads the recipes to copy from the content
# repository, and writes there nothing. Fails unless the check says yes, so one
# that could not run is never taken for a pass.
save_check() {
  step "Save check"
  if [ "${SAVE_CHECK:-}" = off ]; then
    note "NOT RUN: SAVE_CHECK=off. Whether this build saves is not known."
    return
  fi
  local recipes code=0
  recipes=$(. "$env_file" 2>/dev/null; echo "${CONTENT_DIRECTORY:-}")
  node "$editor/scripts/save-check.mjs" ${recipes:+--recipes "$recipes"} || code=$?
  case "$code" in
    0) ;;
    1) note "saving a recipe does not work with this build" ;;
    *) note "the save check could not run (exit $code): this build is not tried" ;;
  esac
  return "$code"
}

build_stopped() {
  local code=$?
  trap - EXIT INT TERM HUP
  [ "$code" != 0 ] || code=1
  if restore_previous; then
    note "the new build is not in use; back on the one from $(cut -c1-8 "$stamp_file")"
    # Not one stopped on purpose (`inactive`), nor a first install's.
    case "$(systemctl --user is-active "$UNIT" || true)" in
      active | activating | failed)
        systemctl --user restart "$UNIT"
        health
        ;;
    esac
  else
    note "the new build is not finished or not proven, and there is no earlier one to go back to"
  fi
  exit "$code"
}

build() {
  step "Build ($repo)"
  local sha dirty=""
  sha=$(git -C "$repo" rev-parse HEAD)
  [ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ] || dirty=" dirty"
  (cd "$repo" && pnpm install --frozen-lockfile)
  keep_previous
  trap build_stopped EXIT
  # Trapped, a signal waits for the build itself to end, so nothing is put
  # back under a build that is still writing.
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP
  rm -f "$stamp_file"
  (cd "$repo" && pnpm --filter recipe-editor build)
  # Before the editor is started on it, while the last one can be put back.
  if [ "$cmd" = update ]; then save_check; fi
  printf '%s%s\n' "$sha" "$dirty" > "$stamp_file"
  trap - EXIT INT TERM HUP
  rm -rf "$previous"
  note "built from ${sha:0:8}${dirty} ($stamp_file)"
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
    step "Enable and start"
    systemctl --user enable --now "$UNIT"
    health
    ;;
  update)
    step "Pull ($repo)"
    [ -z "$(git -C "$repo" status --porcelain --untracked-files=no)" ] || die "$repo has uncommitted changes"
    git -C "$repo" pull --ff-only
    build
    step "Restart"
    systemctl --user restart "$UNIT"
    health
    if [ -f "$unit_dir/todo-app.service" ]; then
      step "Todo app"
      "$repo/scripts/todo-app.sh" update || note "the todo app didn't update; the editor did"
    fi
    ;;
  save-check)
    # The editor can stay up.
    save_check
    ;;
  restart)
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
