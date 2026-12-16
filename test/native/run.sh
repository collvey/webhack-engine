#!/usr/bin/env bash
# Run the native test engine built by test/native/build.sh.
#
#   test/native/run.sh [out-dir] < script.txt > events.jsonl
#
# stdin: the input script (see native_lib.c). stdout: the engine's JSON events,
# one per line. Character options come from WH_* variables (native_options.c).
# The engine keeps its level and lock files in /nethack_data, as in the
# browser; the directory is emptied first so that every run is a new game
# (unless WH_KEEP_DATA=1).
set -euo pipefail
OUT="${1:-build/native}"
OUT="$(cd "$OUT" && pwd)"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
mkdir -p /nethack_data 2>/dev/null || sudo mkdir -p /nethack_data
[ -w /nethack_data ] || sudo chown "$(id -u)" /nethack_data
# WH_KEEP_DATA=1 keeps what the last run left (a save to restore: tutorial-save.test.mjs)
[ "${WH_KEEP_DATA:-}" = 1 ] || rm -rf /nethack_data/* 2>/dev/null || true
cp "$ROOT/sys/wasm/.nethackrc" "$OUT/run/.nethackrc"
cd "$OUT/run"
HOME="$OUT/run" exec "$OUT/webhack-native"
