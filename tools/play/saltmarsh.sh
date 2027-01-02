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
# Each runs alone, under a hard deadline and a memory limit (MEM_MB, 2500); whatever it started is stopped with it, and
# a step that was killed outright is cleared up by the next one. Every step can be run again after it was ended halfway.
# WORK (default: a folder in the system's temp) keeps shots, numbers, art and logs; nothing is written to the repo
# except dist/ and node_modules/. The browser is muted.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${WORK:-${TMPDIR:-/tmp}/bfmc-saltmarsh}"
PORT="${PORT:-5238}"
mkdir -p "$WORK"
export ASSETS="${ASSETS:-$WORK/art}" CACHE="${CACHE:-$WORK/blob-cache}"

# What this script started is noted in $WORK with its start time, which tells it from a later process with its number.
started() { LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null | xargs || true; }
note() { echo "$2 $(started "$2")" > "$WORK/$1.pid"; }
noted() { # its PID, if that very process still runs
  [ -f "$WORK/$1.pid" ] || return 0
  read -r P AT < "$WORK/$1.pid" || return 0
  if [ -n "$AT" ] && [ "$(started "$P")" = "$AT" ]; then echo "$P"; fi
}

# limit <seconds> <command ...>: in a process group of its own, so that stopping it stops its children too (and its
# browser, which has a group of its own). Says the most memory it held, and stops it when that stays over MEM_MB.
# (Memory is the sum of what each process has resident, which counts what they share more than once; only when that is
# over does it ask top, which is slower, for what is theirs alone.)
JOB=""
# what is left of a command whose watcher was killed: its whole group. Its first process may be gone and its children not:
# the group's number stays taken as long as one of them runs, so within the hour what has it and no leader is ours.
orphans() {
  G=""
  [ ! -f "$WORK/group.pid" ] || read -r G _ < "$WORK/group.pid" || true
  if [ -n "$G" ] && { [ -n "$(noted group)" ] || { [ -n "$(find "$WORK/group.pid" -mmin -60)" ] && ! ps -p "$G" >/dev/null 2>&1; }; } && kill -TERM -"$G" 2>/dev/null; then
    sleep 3; kill -KILL -"$G" 2>/dev/null || true
  fi
  rm -f "$WORK/group.pid"
}
limit() {
  CODE=0
  GROUP="$WORK/group.pid" perl -e '
    use POSIX ":sys_wait_h";
    my ($mb, $s) = (shift, shift); my $pid = fork; die "fork: $!" unless defined $pid;
    # (the alarm outlives exec: it ends the command even when this watcher was killed)
    if (!$pid) { setpgrp(0, 0); alarm $s + 15; exec @ARGV or exit 127 }
    { local $ENV{LC_ALL} = "C"; my $at = join " ", split " ", `ps -o lstart= -p $pid`; if (open my $f, ">", $ENV{GROUP}) { print $f "$pid $at\n"; close $f } }
    my ($peak, $over, $end) = (0, 0, time + $s);
    my $own = sub {
      my %in = map { $_ => 1 } @_; my $sum = 0; my %mb = (B => 1 / 1048576, K => 1 / 1024, M => 1, G => 1024);
      for (`top -l 1 -stats pid,mem 2>/dev/null`) { $sum += $2 * $mb{$3} if /^\s*(\d+)\S*\s+([\d.]+)([BKMG])/ && $in{$1} }
      return $sum;
    };
    my $tree = sub {
      my (%kids, %kb, @all);
      for (`ps -axo pid=,ppid=,rss=`) { my ($p, $up, $k) = split; push @{$kids{$up}}, $p; $kb{$p} = $k }
      my ($sum, @q) = (0, $pid);
      while (@q) { my $p = shift @q; push @all, $p if exists $kb{$p}; $sum += $kb{$p} || 0; push @q, @{$kids{$p} || []} }
      return ($sum / 1024, @all);
    };
    my $say = sub { printf STDERR "(%s: %d s, at most %d MB)\n", $ARGV[0], $s - ($end - time), $peak };
    my $stop = sub {
      my ($why, $code) = @_; $SIG{$_} = "IGNORE" for qw(INT TERM HUP);
      print STDERR "$why\n"; my (undef, @all) = $tree->(); kill "-TERM", $pid;
      for (1 .. 10) { last if waitpid($pid, WNOHANG) != 0; select undef, undef, undef, 0.5 }
      kill "-KILL", $pid; kill "KILL", @all if @all; $say->(); exit $code;
    };
    $SIG{$_} = sub { $stop->("stopped", 130) } for qw(INT TERM HUP);
    while (1) {
      if (waitpid($pid, WNOHANG) != 0) { my $c = $?; $say->(); exit($c & 127 ? 128 + ($c & 127) : $c >> 8) }
      $stop->("stopped at its $s s deadline", 142) if time >= $end;
      my ($now, @all) = $tree->(); if ($now > $mb) { my $f = $own->(@all); $now = $f if $f > 0 } $peak = $now if $now > $peak; $over = $now > $mb ? $over + 1 : 0;
      $stop->(sprintf("stopped: %d MB, over its $mb MB", $now), 137) if $over > 4;
      sleep 1;
    }' "${MEM_MB:-2500}" "$@" &
  JOB=$!
  note job "$JOB"
  wait "$JOB" || CODE=$?
  JOB=""; rm -f "$WORK/job.pid"
  orphans
  return "$CODE"
}

# serve: the built page, stopped by its PID when this script ends, however it ends
SERVER=""
stop() {
  for P in $JOB $SERVER; do kill -TERM "$P" 2>/dev/null || true; wait "$P" 2>/dev/null || true; done
  JOB=""; SERVER=""
  rm -f "$WORK/job.pid" "$WORK/server.pid" "$WORK/step.pid"
}
# one step at a time; what a step that was killed outright left running is stopped first
[ -z "$(noted step)" ] || { echo "another step is running (PID $(noted step))" >&2; exit 1; }
for LEFT in "$(noted job)" "$(noted server)"; do
  [ -z "$LEFT" ] || { echo "stopping what an earlier step left running: PID $LEFT" >&2; kill -TERM "$LEFT" 2>/dev/null || true; sleep 7; kill -KILL "$LEFT" 2>/dev/null || true; }
done
orphans
note step "$$"
trap stop EXIT
trap 'exit 130' INT TERM HUP
serve() {
  [ -f "$ROOT/dist/.built" ] && [ -f "$ROOT/dist/play/index.html" ] || { echo "no finished build in dist/: run the checks step first" >&2; exit 1; }
  cd "$ROOT"
  perl -e 'alarm shift; exec @ARGV' "$1" ./node_modules/.bin/vite preview --port "$PORT" --strictPort > "$WORK/preview.log" 2>&1 &
  SERVER=$!
  note server "$SERVER"
  for _ in $(seq 1 40); do
    sleep 0.5
    kill -0 "$SERVER" 2>/dev/null || break # (the port is another server's)
    # ours says it is up, and answers with the game's page, not the site's
    if grep -q "localhost:" "$WORK/preview.log" && curl -sf "http://localhost:$PORT/play?ui=0" | grep -q 'Play (preview)'; then return; fi
  done
  echo "the preview did not start:" >&2; cat "$WORK/preview.log" >&2; exit 1
}

# usage: what the steps are, from the top of this file
usage() { sed -n '2,/^set -eu/p' "$0" | sed '$d' >&2; exit 2; }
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
    rm -rf "$ROOT/dist" # (a build that fails or is ended halfway must not leave the last one to be shot in its place)
    limit 90 bun run lint
    limit 450 bun run build
    : > "$ROOT/dist/.built" ;;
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
    IDS="$(bun src/fetch.mjs saltmarsh --plan | sed -n "$HALF" | cut -d' ' -f1)"
    [ -n "$IDS" ] || { echo "no list of models" >&2; exit 1; } # (without names build.mjs would build the whole lab)
    # shellcheck disable=SC2086
    limit 540 bun src/build.mjs $IDS ;;
  vehicle)
    case "${1:-}" in car|hatch|pickup|van) KIND="$1" ;; *) usage ;; esac
    cd "$ROOT"
    limit 490 "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" -b --factory-startup -noaudio -t 6 --python-exit-code 1 -P tools/art/blender/build_vehicle.py -- "$KIND" "$ASSETS/raw" "$WORK/vehicle_$KIND.png"
    cd "$ROOT/tools/art" && limit 90 bun src/build.mjs "vehicle_$KIND"
    echo "look at: $WORK/vehicle_$KIND.png" ;;
  *) usage ;;
esac
