#!/bin/sh
# One run that measures, bakes, checks and shoots the proof of the fox animations, from the repo root or anywhere:
#   sh tools/anim/proof.sh
# Steps (each under a hard deadline; with MAC_SLOT_LOCK=<file> each heavy step also holds that lock, so other heavy
# jobs on the machine wait their turn, and lets it go between steps):
#   weapons.mjs (weapon data, shapes) -> envelope.mjs (body and clothes) -> bake.mjs -> publish.mjs --local -> check.mjs
#   -> lint, build and unit tests at the root -> Vite (outside the lock) -> stills.mjs and record.mjs --local
# A failing measure or bake stops the run; a failing check or test is reported and the proof is still shot, so what
# fails can be seen. Logs and the exit code of every step go to build/proof/run/. Vite is stopped by its PID at the end.
# CHROMIUM_PATH=<binary> picks the headless Chromium (stills.mjs, record.mjs); PORT the dev server's port (5193).
set -u
ANIM="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$ANIM/../.." && pwd)"
LOGS="$ANIM/build/proof/run"
PORT="${PORT:-5193}"
mkdir -p "$LOGS"
: > "$LOGS/summary.txt"
VITE=""
cleanup() { [ -n "$VITE" ] && kill -TERM "$VITE" 2>/dev/null; sleep 1; [ -n "$VITE" ] && kill -KILL "$VITE" 2>/dev/null; }
trap cleanup EXIT INT TERM

# step <name> <deadline s> <dir> <command...>: runs it (holding the lock if set), logs, records the exit code
step() {
  name="$1"; secs="$2"; dir="$3"; shift 3
  start=$(date +%s)
  if [ -n "${MAC_SLOT_LOCK:-}" ]; then
    (cd "$dir" && lockf -k -t 3000 "$MAC_SLOT_LOCK" perl -e 'alarm shift; exec @ARGV' "$secs" "$@") > "$LOGS/$name.log" 2>&1
  else
    (cd "$dir" && perl -e 'alarm shift; exec @ARGV' "$secs" "$@") > "$LOGS/$name.log" 2>&1
  fi
  code=$?
  echo "$name: exit $code, $(( $(date +%s) - start )) s" | tee -a "$LOGS/summary.txt"
  return $code
}

step weapons 300 "$ANIM" bun src/weapons.mjs || exit 1
step envelope 600 "$ANIM" bun src/envelope.mjs || exit 1
step bake 600 "$ANIM" bun src/bake.mjs || exit 1
step publish-local 120 "$ANIM" bun src/publish.mjs --local || exit 1
step check 1200 "$ANIM" bun src/check.mjs
step lint 300 "$ROOT" bun run lint
step build 600 "$ROOT" bun run build
step test 600 "$ROOT" bun test

# the dev server, outside the lock (it idles between requests)
(cd "$ROOT" && exec perl -e 'alarm shift; exec @ARGV' 3600 ./node_modules/.bin/vite --port "$PORT" --strictPort) > "$LOGS/vite.log" 2>&1 &
VITE=$!
for _ in $(seq 1 60); do curl -sf "http://localhost:$PORT/" > /dev/null && break; sleep 1; done
step stills 900 "$ANIM" bun src/stills.mjs "http://localhost:$PORT"
step record 900 "$ANIM" bun src/record.mjs "http://localhost:$PORT" --local
echo "logs: $LOGS" | tee -a "$LOGS/summary.txt"
