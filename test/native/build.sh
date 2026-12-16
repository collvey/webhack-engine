#!/usr/bin/env bash
# Build the engine as a native program for tests (no Emscripten needed).
#
#   test/native/build.sh [out-dir]        default out-dir: build/native
#
# Output: <out-dir>/webhack-native and <out-dir>/run/ (its working directory:
# nhdat, dungeon, sysconf). Run it with test/native/run.sh.
#
# The same sources and -D flags as scripts/build-wasm.sh, compiled with the
# host compiler. test/native/emscripten.h turns the JavaScript snippets into
# no-ops and native_lib.c implements, over stdin, what the engine imports
# from win/headless/headless_lib.js. The engine therefore runs the same C
# code paths as in the browser, including INTERACT and ACTION.
#
# A native build cannot read the committed data archive: its levels, quest
# text and dungeon description are binary files laid out for wasm32. The
# script rebuilds the ones a test game touches with the engine's own tools
# (makedefs, dgn_comp, lev_comp) and takes everything else from sys/wasm/nhdat.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
OUT="${1:-build/native}"
CC="${CC:-cc}"
CXX="${CXX:-c++}"
mkdir -p "$OUT/obj" "$OUT/run" "$OUT/tree/dat" "$OUT/tree/util"
OUT="$(cd "$OUT" && pwd)"

DEFS="-D__EMSCRIPTEN__ -DWH_NATIVE_TEST -DTILES -DHEADLESS -DDLB -DSAFEPROCS -DNOTPARMDECL -DNOMAIL -DUNIX -DWASM"
INC="-Itest/native -Iinclude -Iwin/headless -Isys/share"

# The source list is the one scripts/build-wasm.sh compiles.
SRCS=$(sed -n '/win\/headless\/main_wasm.c/,/win\/headless\/save_slots.c/p' scripts/build-wasm.sh | tr -d '\\' | tr '\n' ' ')
echo "== compiling the engine ($(echo $SRCS | wc -w) files)"
for f in $SRCS test/native/native_lib.c test/native/native_options.c test/native/native_stubs.c; do
  o="$OUT/obj/$(echo "$f" | tr '/' '_').o"
  if [ ! -f "$o" ] || [ "$f" -nt "$o" ] || [ -n "$(find include src win/headless test/native -name '*.h' -newer "$o" -print -quit)" ]; then
    case "$f" in
      *.cpp) "$CXX" -w -O1 -g $DEFS $INC -c "$f" -o "$o" ;;
      *)     "$CC"  -w -O1 -g $DEFS $INC -c "$f" -o "$o" ;;
    esac
  fi
done
"$CXX" -o "$OUT/webhack-native" "$OUT"/obj/*.o

echo "== building native data"
"$CC" -w -O1 $DEFS $INC -o "$OUT/makedefs" util/makedefs.c src/monst.c src/objects.c
"$CC" -w -O1 $DEFS $INC -o "$OUT/dgn_comp" sys/share/dgn_yacc.c sys/share/dgn_lex.c util/dgn_main.c util/panic.c src/alloc.c
"$CC" -w -O1 $DEFS $INC -o "$OUT/lev_comp" sys/share/lev_yacc.c sys/share/lev_lex.c util/lev_main.c util/panic.c \
  src/alloc.c src/drawing.c src/decl.c src/monst.c src/objects.c
cp dat/dungeon.def dat/quest.txt "$OUT/tree/dat/"
(cd "$OUT/tree/util" && "$OUT/makedefs" -e >/dev/null && "$OUT/makedefs" -q >/dev/null)
(cd "$OUT/tree/dat" && "$OUT/dgn_comp" dungeon.pdf >/dev/null)
mkdir -p "$OUT/tree/lev"
(cd "$OUT/tree/lev" && rm -f ./*.lev && "$OUT/lev_comp" "$OLDPWD"/dat/*.des >/dev/null)
node test/native/pack-data.mjs "$OUT"
cp sys/wasm/sysconf "$OUT/run/sysconf"
echo "== done: $OUT/webhack-native"
