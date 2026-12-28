#!/bin/sh
# Saltmarsh Point's heavy steps (#23), one command each, in this order:
#   sh tools/play/saltmarsh.sh install          the page's and this tool's packages
#   sh tools/play/saltmarsh.sh checks           lint, types and the build (dist/ serves the steps below)
#   sh tools/play/saltmarsh.sh test             the district's tests
#   sh tools/play/saltmarsh.sh shots [view ...] every view, or those named, desktop and phone, into $WORK/shots
#   sh tools/play/saltmarsh.sh budget           frame times, triangles and draws of the heaviest views
#   sh tools/play/saltmarsh.sh art              downloads the 21 approved CC0 models (58 MB) and prepares them
#   sh tools/play/saltmarsh.sh vehicle <kind>   Blender: car, hatch, pickup or van, with a sheet to look at
# Each runs alone under a hard deadline; whatever it started is stopped with it. MAC_SLOT_LOCK=<file> makes it wait for
# that lock first and hold it until it ends, so other heavy jobs on the machine take turns with it.
# WORK (default: a folder in the system's temp) keeps shots, numbers, art and logs; nothing is written to the repo
# except dist/ and node_modules/. The browser is muted.
set -eu
if [ -n "${MAC_SLOT_LOCK:-}" ] && [ -z "${SLOT_HELD:-}" ]; then
  SLOT_HELD=1 exec lockf -k -t 3000 "$MAC_SLOT_LOCK" sh "$0" "$@"
fi
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${WORK:-${TMPDIR:-/tmp}/bfmc-saltmarsh}"
PORT="${PORT:-5197}"
mkdir -p "$WORK"
export ASSETS="${ASSETS:-$WORK/art}" CACHE="${CACHE:-$WORK/blob-cache}"

# limit <seconds> <command ...>: in a process group of its own, so that stopping it stops its children too
JOB=""
limit() {
  CODE=0
  perl -e '
    my $s = shift; my $pid = fork; die "fork: $!" unless defined $pid;
    if (!$pid) { setpgrp(0, 0); exec @ARGV or exit 127 }
    my $stop = sub { my ($why, $code) = @_; print STDERR "$why\n"; kill "-TERM", $pid; sleep 5; kill "-KILL", $pid; exit $code };
    $SIG{ALRM} = sub { $stop->("stopped at its $s s deadline", 142) };
    $SIG{$_} = sub { $stop->("stopped", 130) } for qw(INT TERM HUP);
    alarm $s; waitpid $pid, 0; exit($? & 127 ? 128 + ($? & 127) : $? >> 8)' "$@" &
  JOB=$!
  wait "$JOB" || CODE=$?
  JOB=""
  return "$CODE"
}

# serve: the built page, stopped by its PID when this script ends, however it ends
SERVER=""
stop() {
  for P in $JOB $SERVER; do kill -TERM "$P" 2>/dev/null || true; wait "$P" 2>/dev/null || true; done
  JOB=""; SERVER=""
}
trap stop EXIT
trap 'exit 130' INT TERM HUP
serve() {
  [ -f "$ROOT/dist/play/index.html" ] || { echo "no dist/play: run the checks step first" >&2; exit 1; }
  cd "$ROOT"
  perl -e 'alarm shift; exec @ARGV' "$1" ./node_modules/.bin/vite preview --port "$PORT" --strictPort > "$WORK/preview.log" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 40); do
    sleep 0.5
    kill -0 "$SERVER" 2>/dev/null || break # (the port is another server's)
    # ours says it is up, and answers with the game's page, not the site's
    if grep -q "localhost:" "$WORK/preview.log" && curl -sf "http://localhost:$PORT/play?ui=0" | grep -q 'Play (preview)'; then return; fi
  done
  echo "the preview did not start:" >&2; cat "$WORK/preview.log" >&2; exit 1
}

ALL="sm_gull sm_harbor sm_promenade sm_market sm_docks sm_quay sm_fishquay sm_boathouse sm_pier sm_boatyard sm_bait sm_causeway sm_beach sm_light sm_fort sm_sign sm_over"
STEP="${1:-}"
[ $# -gt 0 ] && shift
case "$STEP" in
  install)
    cd "$ROOT" && limit 600 bun install --frozen-lockfile
    cd "$ROOT/tools/play" && limit 300 bun install --frozen-lockfile ;;
  checks)
    cd "$ROOT"
    limit 120 bun run lint
    limit 420 bun run build ;;
  test)
    cd "$ROOT" && limit 420 bun test src/districts ;;
  shots)
    serve 1800
    cd "$ROOT/tools/play"
    # shellcheck disable=SC2086
    BASE="http://localhost:$PORT" OUT="$WORK/shots" VARIANTS='district=saltmarsh' LIMIT_S=1500 limit 1560 bun src/capture.mjs desktop phone ${*:-$ALL}
    echo "shots: $WORK/shots" ;;
  budget)
    serve 900
    cd "$ROOT/tools/play"
    # the street with most in it, the longest view, the most draws, and the widest one
    BASE="http://localhost:$PORT" QUERY='district=saltmarsh' VIEWS="${VIEWS:-sm_gull,sm_harbor,sm_quay,sm_boathouse,sm_over}" OUT="$WORK/budget.json" LIMIT_S=600 limit 660 bun src/budget.mjs desktop phone ;;
  art)
    cd "$ROOT/tools/art"
    limit 300 bun install --frozen-lockfile
    limit 900 bun src/fetch.mjs saltmarsh
    limit 600 bun src/build.mjs saltmarsh ;;
  vehicle)
    KIND="${1:?which one: car, hatch, pickup or van}"
    cd "$ROOT"
    limit 900 "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" -b --factory-startup -noaudio -t 6 --python-exit-code 1 -P tools/art/blender/build_vehicle.py -- "$KIND" "$ASSETS/raw" "$WORK/vehicle_$KIND.png"
    echo "look at: $WORK/vehicle_$KIND.png" ;;
  *)
    sed -n '2,9p' "$0" >&2; exit 2 ;;
esac
