#!/usr/bin/env bash
# The todo app (websites/todo) as a systemd user service, beside the recipe
# editor and with the same sign-in, so a phone can use it.
#
#     scripts/todo-app.sh install    write the env file (once) and the unit,
#                                    build, enable + start
#     scripts/todo-app.sh update     build this checkout, restart, health-check
#                                    (no pull: workstation-editor.sh update
#                                    does that, and then runs this)
#     scripts/todo-app.sh restart | stop | status | logs
#     scripts/todo-app.sh uninstall  disable and remove the unit; the lists and
#                                    the env file stay
#
# It listens on this computer alone (127.0.0.1). A phone comes in through an
# HTTPS address: point the LAN's TLS proxy at the port below, as the recipe
# editor's is pointed at its own (websites/todo/README.md, "On your phone").
#
# Its environment is ~/.config/todo-app/todo.env (mode 600), written by
# `install` when absent:
#   CONTENT_DIRECTORY  the lists, a git repository of their own
#   TODO_USERS         who may sign in: the recipe editor's users folder
#   TODO_SETTINGS      where the sign-ins are kept, the timers and the phones
#                      they ring (their push keys are made there by itself)
#   AUTH_SECRET        made here
#   PORT               3005
set -euo pipefail

UNIT=todo-app.service
repo=$(cd "$(dirname "$0")/.." && pwd)
app="$repo/websites/todo"
config_dir="$HOME/.config/todo-app"
env_file="$config_dir/todo.env"
unit_dir="$HOME/.config/systemd/user"
unit_file="$unit_dir/$UNIT"

usage() { sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; }
note() { printf '   %s\n' "$*"; }
die() { printf 'todo-app: %s\n' "$*" >&2; exit 1; }
port() { (. "$env_file"; echo "${PORT:-3005}"); }

write_env() {
  [ -f "$env_file" ] && { note "kept $env_file"; return; }
  local recipes="${RECIPES:-$HOME/Projects/recipe-content}"
  [ -d "$recipes/users" ] ||
    die "no $recipes/users. Name the recipe editor's content: RECIPES=<folder> $0 install"
  mkdir -p "$config_dir"
  (
    umask 077
    cat > "$env_file" <<EOF
CONTENT_DIRECTORY="$HOME/Projects/todo-lists"
TODO_USERS="$recipes/users"
TODO_SETTINGS="$config_dir/settings"
AUTH_SECRET="$(openssl rand -base64 32)"
PORT=3005
EOF
  )
  note "wrote $env_file"
}

write_unit() {
  local node
  node=$(command -v node) || die "node is not on PATH"
  mkdir -p "$unit_dir"
  cat > "$unit_file" <<EOF
[Unit]
Description=Todo app
Documentation=file://$app/README.md

[Service]
Type=simple
WorkingDirectory=$app
EnvironmentFile=$env_file
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
# git comes from this PATH (the one install ran with).
Environment=PATH=$PATH
ExecStart=$node node_modules/next/dist/bin/next start -H 127.0.0.1 -p \${PORT}
Restart=on-failure
RestartSec=5
TimeoutStopSec=20

[Install]
WantedBy=default.target
EOF
  note "wrote $unit_file"
}

# Stopped meanwhile: a phone shows the lists it kept. A build that fails puts
# back the one before it.
build() {
  systemctl --user stop "$UNIT" 2>/dev/null || true
  rm -rf "$app/.next-previous"
  [ ! -d "$app/.next" ] || mv "$app/.next" "$app/.next-previous"
  if (cd "$app" && ./node_modules/.bin/next build --webpack); then
    rm -rf "$app/.next-previous"
    return
  fi
  rm -rf "$app/.next"
  [ ! -d "$app/.next-previous" ] || {
    mv "$app/.next-previous" "$app/.next"
    systemctl --user start "$UNIT"
  }
  die "the build failed, so the app is as it was"
}

health() {
  local url code
  url="http://127.0.0.1:$(port)/login"
  for _ in $(seq 1 30); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$url" || true)
    [ "$code" = 200 ] && { note "healthy: $url"; return; }
    sleep 1
  done
  journalctl --user -u "$UNIT" -n 30 --no-pager || true
  die "not healthy: $url answered ${code:-nothing}"
}

case "${1:-}" in
  install)
    write_env
    write_unit
    systemctl --user daemon-reload
    build
    systemctl --user enable --now "$UNIT"
    systemctl --user restart "$UNIT"
    health
    ;;
  update)
    [ -f "$unit_file" ] || die "not installed here"
    build
    systemctl --user restart "$UNIT"
    health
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
    note "removed $unit_file (kept $env_file and the lists)"
    ;;
  -h | --help) usage ;;
  *) usage >&2; exit 2 ;;
esac
