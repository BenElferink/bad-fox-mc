#!/bin/sh
# Measures, bakes, checks and shoots the proof of the fox animations, one step per call, from any folder:
#   sh tools/anim/proof.sh          lists the steps in the order to run them, each with its deadline
#   sh tools/anim/proof.sh <step>   runs that step and exits with its own code
# - Every step ends within its deadline (STEPS, seconds: the dev server's start-up included), with everything it started:
#   124 when the deadline ended it, 2 for an unknown step, 3 when a step it needs has not finished.
# - A step that was ended halfway can simply run again. build/proof/done/<step> is written only when a step succeeds, and
#   removed when it (or a step it is made from) starts again; a step refuses to run on the output of an unfinished one.
#   After editing a clip or a tool, run the steps that read it again: the marks do not know about edits.
# - A failing check, lint, build or test keeps nothing back: the proof can still be shot, so what fails can be seen.
# The output goes to build/proof/run/<step>.log (its end is printed) and one line per run to build/proof/run/summary.txt.
# CHROMIUM_PATH=<binary> picks the headless Chromium (stills, record); PORT the dev server's port (5193).
set -u
ANIM="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$ANIM/../.." && pwd)"
LOGS="$ANIM/build/proof/run"
DONE="$ANIM/build/proof/done"
PORT="${PORT:-5193}"
STEPS="weapons:300 envelope:600 bake:300 publish-local:120 check-clips:300 check-ride:600 check-held:600 lint:120 build:300 test:300 stills:660 record:660"

# the steps whose output a step reads
needs() {
  case "$1" in
    publish-local | check-clips) echo "weapons bake" ;;
    check-held) echo "weapons envelope" ;;
    stills | record) echo "publish-local" ;;
  esac
}

# the dev server, for the step that calls it: whatever a step leaves running is ended with it (deadline, below)
serve() {
  if curl -s -m 2 "http://localhost:$PORT/" > /dev/null; then echo "port $PORT is taken: set PORT"; exit 1; fi
  (cd "$ROOT" && exec ./node_modules/.bin/vite --port "$PORT" --strictPort) > "$LOGS/vite.log" 2>&1 &
  vite=$!
  for _ in $(seq 1 30); do
    kill -0 "$vite" 2> /dev/null || break
    curl -sf -m 2 "http://localhost:$PORT/" > /dev/null && return
    sleep 1
  done
  echo "the dev server did not start:"; cat "$LOGS/vite.log"; exit 1
}

# what each step runs
inside() {
  cd "$ANIM" || exit 1
  case "$1" in
    weapons | envelope | bake) exec bun "src/$1.mjs" ;;
    publish-local) exec bun src/publish.mjs --local ;;
    check-*) exec bun src/check.mjs "${1#check-}" ;;
    lint | build) cd "$ROOT" && exec bun run "$1" ;;
    test) cd "$ROOT" && exec bun test ;;
    stills) serve; bun src/stills.mjs "http://localhost:$PORT" ;;
    record) serve; bun src/record.mjs "http://localhost:$PORT" --local ;;
  esac
}

# deadline <seconds> <command...>: runs it in a process group of its own. At the deadline, or when this is told to stop,
# the group gets SIGTERM and 10 s later SIGKILL; what the command leaves running (the dev server) is ended the same way.
deadline() {
  perl -e '
    my $s = shift; my $code;
    defined(my $pid = fork) or die "fork: $!";
    if (!$pid) { setpgrp; exec @ARGV; exit 127 }
    my $stop = sub { if (defined $code) { kill "KILL", -$pid } else { $code = shift; kill "TERM", -$pid; alarm 10 } };
    $SIG{ALRM} = sub { $stop->(124) };
    $SIG{HUP} = sub { $stop->(129) }; $SIG{INT} = sub { $stop->(130) }; $SIG{TERM} = sub { $stop->(143) };
    alarm $s;
    waitpid $pid, 0;
    my $own = $?;
    alarm 0;
    kill "TERM", -$pid;
    for (1 .. 50) { last unless kill 0, -$pid; select undef, undef, undef, 0.1 }
    kill "KILL", -$pid;
    exit(defined $code ? $code : $own & 127 ? 128 + ($own & 127) : $own >> 8);
  ' "$@"
}

if [ "${1:-}" = --inside ]; then inside "$2"; exit $?; fi

if [ $# -eq 0 ]; then
  for s in $STEPS; do
    n="$(needs "${s%:*}")"
    printf '%-14s %3s s%s%s\n' "${s%:*}" "${s#*:}" "${n:+  needs: $n}" "$([ -f "$DONE/${s%:*}" ] && echo '  (done)')"
  done
  exit 0
fi

step="$1"
secs=""
for s in $STEPS; do [ "${s%:*}" = "$step" ] && secs="${s#*:}"; done
[ -n "$secs" ] || { echo "no step $step; the steps: $(for s in $STEPS; do printf '%s ' "${s%:*}"; done)"; exit 2; }
mkdir -p "$LOGS" "$DONE"
for n in $(needs "$step"); do
  [ -f "$DONE/$n" ] || { echo "$step needs $n, which has not finished: sh tools/anim/proof.sh $n"; exit 3; }
done
# this step's mark goes, and that of every step made from it (STEPS is in order, so one pass reaches them all)
rm -f "$DONE/$step"
for s in $STEPS; do
  for n in $(needs "${s%:*}"); do [ -f "$DONE/$n" ] || rm -f "$DONE/${s%:*}"; done
done

start=$(date +%s)
deadline "$secs" sh "$ANIM/proof.sh" --inside "$step" > "$LOGS/$step.log" 2>&1
code=$?
[ $code -eq 0 ] && : > "$DONE/$step"
tail -n 40 "$LOGS/$step.log"
echo "$(date '+%Y-%m-%d %H:%M') $step: exit $code, $(($(date +%s) - start)) s" | tee -a "$LOGS/summary.txt"
exit $code
