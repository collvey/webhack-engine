# webhack-engine

The game engine behind [WebHack](https://github.com/collvey/WebHack) (roguelike.run) and
[WebHack-Steam](https://github.com/collvey/WebHack-Steam): NetHack 3.6.7 plus a headless
window port, compiled to WebAssembly. This repository owns the C source, the WebAssembly
build and the in-game text translations; the two clients own their user interfaces and
consume the engine as a versioned dependency.

🎮 **WebHack is coming to Steam** — [Wishlist on Steam](https://store.steampowered.com/app/5460850/WebHack/?utm_source=github&utm_medium=readme)

NetHack is © 1985–2020 Stichting Mathematisch Centrum, Amsterdam, and the NetHack
DevTeam, distributed under the NetHack General Public License (NGPL); see
[`dat/license`](dat/license). This repository is a modified version released under the
same license. The upstream NetHack release notes are in [`README`](README).

## What a release contains

Every tag `v*` publishes a GitHub Release with exactly these files:

| File | What it is |
|---|---|
| `nethack.js` | Emscripten loader (`MODULARIZE`, export name `NetHackModule`) |
| `nethack.wasm` | the compiled engine |
| `nethack.data` | preloaded virtual filesystem: `.nethackrc`, `sysconf`, `nhdat`, `nhdat.zh-CN`, `dungeon` |
| `SHA256SUMS` | checksums of the three files above |
| `manifest.json` | version, source commit, Emscripten version, per-file size and checksum |

The clients copy the three engine files into `webhack-client/public/` and run them in a
Web Worker (`nethack.worker.js`, which lives in the clients). The engine's exported
functions and the message protocol are defined in `win/headless/`.

## Building

```sh
scripts/build-wasm.sh            # output in dist/
OUT_DIR=/tmp/out scripts/build-wasm.sh
EMCC=/path/to/emcc scripts/build-wasm.sh
```

Requires Emscripten. Releases are built with the version pinned in
`.github/workflows/build.yml`; building with the same version reproduces the released
files byte for byte on Windows and Linux alike (`nethack.js` embeds the output
directory name, so always build into `dist/`). `scripts/build_wasm_simple.cmd` is the original Windows script with
identical flags, kept for reference.

## Tests

```sh
test/native/build.sh                           # the engine as a native program, in build/native
node test/native/tutorial-route.test.mjs       # plays the tutorial's compulsory route with keys
node test/native/tutorial-rules.test.mjs       # hunger, death and #quit in a tutorial game
node test/native/twoweapon.test.mjs            # #twoweapon and the weapon swap as INTERACT actions
node test/native/debug.test.mjs                # the debug command line: #debug and the action "debug"
node test/native/effects-events.test.mjs       # MISSILE and REVEAL: things in flight and squares a detection shows
node test/native/explore.test.mjs              # auto-explore, and stairs that can be reached (protocol/explore.md)
node test/native/objects.test.mjs              # OBJECTS: what the hero knows of object types (looks, names)
node test/native/stairs.test.mjs               # where each staircase leads (protocol/stairs.md), and auto-explore never climbs
node test/native/demo.test.mjs                 # where the free demo ends (protocol/demo.md)
node test/native/level-maps.test.mjs           # the remembered maps of other levels (protocol/level-maps.md)
node test/native/buildings.test.mjs            # walls and doors as they stand, whatever has been seen (protocol/buildings.md)
node test/native/self-hints.test.mjs           # a skill that can be advanced, and what a prayer would fix (protocol/self.md)
node test/native/engulf.test.mjs               # inside a monster: which one, its health, what it does (protocol/engulf.md)
node test/native/skills.test.mjs               # the skills panel: SKILLS and the action "enhance" (protocol/skills.md)
node test/native/hero.test.mjs                 # the hero's page: HERO (protocol/hero.md)
```

No Emscripten is needed: `test/native/` compiles the same sources with the host
compiler, turns the JavaScript snippets into no-ops and feeds the engine from
stdin, so the C code that runs in the browser (including `INTERACT` and
`ACTION`) can be driven turn by turn from a Node script. CI runs these after
the WebAssembly build.

## Debug command line

`#debug` asks for one line and runs it; an interface sends the same line as an
action, `{"a":"debug","line":"fullmap on"}`. The first command in an ordinary game
asks whether to turn debug mode on. `help` lists the commands: full map vision
(`fullmap on|off`), `map`, `light`, `tp x y`, `level <name|depth>`, `char ...`
(level, hit points, attributes, gold, intrinsics, polymorph), `heal`, `mon
add|kill|set|list`, `item add|equip|del|set`, `identify`, `terrain x y <type>` and
`trap x y <name>`. Debug commands take no game time.

With full map vision on, every square of the level is redrawn each time the engine
waits for a command, with its trap, top object and monster, and `MAP_FRAME.light`
marks every square as in sight and lit. The engine does not save the switch: after
each debug command it emits `DEBUG {"debug":bool,"fullmap":bool}`, the interface
keeps that with the save slot and sends `fullmap on` again after loading. The code
is `src/whdebug.c`.

## Layout

- `src/`, `include/`, `dat/` — NetHack 3.6.7 engine (with WebHack modifications, e.g. `nhi18n.c` for runtime translation)
  `include/date.h`, `onames.h` and `pm.h` are generated by `util/makedefs` but committed, so the build needs no native toolchain and stays byte-for-byte reproducible
- `win/headless/` — the window port that talks JSON over stdout/stdin to the web client, the save-slot API, and the JS library the engine imports
- `sys/wasm/` — WASM configuration and the preloaded files (`nhdat*`, `sysconf`, `dungeon`, `.nethackrc`)
- `sys/`, `win/` (other ports), `util/`, `doc/`, `DEVEL/` — upstream NetHack, unchanged
- `locales/` — in-game text translations: `webhack.pot` (template), `zh-CN/webhack.po`, and the translated data files compiled into `nhdat.zh-CN`; see `locales/README.md`
- `scripts/` — the build script, the i18n tooling that generates the C catalog and `nhdat.zh-CN` from the `.po` files, and data-extraction helpers used when the clients' game-data tables were first derived from the C sources

## Releasing a new engine version

1. Merge the change to `main` (CI builds it and uploads the files as a workflow artifact).
2. Tag and push: `git tag v3.6.7-webhack.N && git push origin v3.6.7-webhack.N`.
3. CI creates the Release. Each client then bumps the version it pins and reviews the
   change in its own pull request.
