#!/bin/sh
# Saltmarsh Point's heavy steps (#23), one command each; none runs longer than 10 minutes:
#   sh tools/play/saltmarsh.sh install                   the page's and this tool's packages
#   sh tools/play/saltmarsh.sh checks                    lint, types and the build (dist/ serves the steps below)
#   sh tools/play/saltmarsh.sh test                      the district's tests
#   sh tools/play/saltmarsh.sh shots <desktop|phone> <1|2|3|close|view ...>  a third of the views, close-ups, or the views named, into
#                                                        $WORK/shots; as the code draws it all, before any model is built
#   sh tools/play/saltmarsh.sh art                       downloads the 21 approved CC0 models (58 MB); run again, it goes on
#   sh tools/play/saltmarsh.sh art-build <1|2>           prepares the first or the second half of them
#   sh tools/play/saltmarsh.sh vehicle <kind>            Blender: car, hatch, pickup or van, with a sheet to look at; packs it
#   sh tools/play/saltmarsh.sh model-shots <as shots>    the same with the models built above, from this disk, into $WORK/shots-models
#   sh tools/play/saltmarsh.sh budget <desktop|phone>    frame times, triangles and draws of the heaviest views, as the code draws it all
#   sh tools/play/saltmarsh.sh model-budget <desktop|phone>  the same with the models
# The order for a window: install, checks, test, shots desktop 1, 2, 3 and close (the layout can be judged from here on),
# art, art-build, the vehicles, then the shots and the budget with the models.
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
PORT="${PORT:-5238}"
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

# usage: what the steps are, from the top of this file
usage() { sed -n '2,15p' "$0" >&2; exit 2; }
# the views in three parts, neighbours together
PART1="sm_gull sm_harbor sm_promenade sm_market sm_sign sm_over"
PART2="sm_docks sm_quay sm_fishquay sm_boathouse sm_pier sm_boatyard"
PART3="sm_bait sm_causeway sm_beach sm_light sm_fort"
# tier <word>: desktop or phone, or the usage
tier() { case "${1:-}" in desktop|phone) ;; *) usage ;; esac; }
STEP="${1:-}"
[ $# -gt 0 ] && shift
case "$STEP" in
  install)
    cd "$ROOT" && limit 360 bun install --frozen-lockfile
    cd "$ROOT/tools/play" && limit 180 bun install --frozen-lockfile ;;
  checks)
    cd "$ROOT"
    limit 90 bun run lint
    limit 450 bun run build ;;
  test)
    cd "$ROOT" && limit 420 bun test src/districts ;;
  shots|model-shots)
    tier "${1:-}"; TIER="$1"; shift
    case "${1:-}" in 1) set -- $PART1 ;; 2) set -- $PART2 ;; 3) set -- $PART3 ;; close) export LOOKS="$ROOT/tools/play/saltmarsh-looks.json"; set -- sm_market ;; sm_*) ;; *) usage ;; esac
    INTO="$WORK/shots"; [ "$STEP" = shots ] || { INTO="$WORK/shots-models"; export ART="$ASSETS/out"; }
    serve 560
    cd "$ROOT/tools/play"
    BASE="http://localhost:$PORT" OUT="$INTO" VARIANTS='district=saltmarsh' LIMIT_S=500 limit 520 bun src/capture.mjs "$TIER" "$@"
    echo "shots: $INTO" ;;
  budget|model-budget)
    tier "${1:-}"
    [ "$STEP" = budget ] || export ART="$ASSETS/out"
    serve 560
    cd "$ROOT/tools/play"
    # the street with most in it, the longest view, the most draws, and the widest one
    BASE="http://localhost:$PORT" QUERY='district=saltmarsh' VIEWS="${VIEWS:-sm_gull,sm_harbor,sm_quay,sm_boathouse,sm_over}" OUT="$WORK/$STEP-$1.json" LIMIT_S=500 limit 520 bun src/budget.mjs "$1" ;;
  art)
    cd "$ROOT/tools/art"
    limit 120 bun install --frozen-lockfile
    limit 420 bun src/fetch.mjs saltmarsh ;;
  art-build)
    case "${1:-}" in 1) HALF=1,11p ;; 2) HALF=12,21p ;; *) usage ;; esac
    cd "$ROOT/tools/art"
    # shellcheck disable=SC2046
    limit 540 bun src/build.mjs $(bun src/fetch.mjs saltmarsh --plan | sed -n "$HALF" | cut -d' ' -f1) ;;
  vehicle)
    case "${1:-}" in car|hatch|pickup|van) KIND="$1" ;; *) usage ;; esac
    cd "$ROOT"
    limit 490 "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" -b --factory-startup -noaudio -t 6 --python-exit-code 1 -P tools/art/blender/build_vehicle.py -- "$KIND" "$ASSETS/raw" "$WORK/vehicle_$KIND.png"
    cd "$ROOT/tools/art" && limit 90 bun src/build.mjs "vehicle_$KIND"
    echo "look at: $WORK/vehicle_$KIND.png" ;;
  *) usage ;;
esac
