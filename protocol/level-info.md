# Level info: what level the hero is on

One description of the current level, shared by the engine, the clients and the asset registry
(WebHack-Atlas `registry.json`). The engine sends it; nobody else works it out from the map.

- The engine writes it as `level` in every `MAP_FRAME` (`win/headless/winheadless.c`, `wh_level_info_json`).
- Every value it can carry is listed in [`level-info.json`](level-info.json), which
  `scripts/level-info.py` writes from the engine's own tables. `python3 scripts/level-info.py --check`
  fails when the committed list is out of date.
- A client or a registry uses only values from that list. A value that is not in it matches nothing.

## The object

```json
"level": {
  "v": 1,
  "branch": "The Gnomish Mines",
  "dlevel": 4,
  "depth": 8,
  "file": "minetn-4",
  "rooms": [ { "type": "temple", "x": 30, "y": 5, "w": 7, "h": 5 } ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `v` | number | Version of this object. Now `1`. |
| `branch` | string | The dungeon branch, by the name in `dat/dungeon.def`: one of `branches` in `level-info.json`. |
| `dlevel` | number | Level number inside the branch, from 1. |
| `depth` | number | Depth below the surface, as the status line shows it. |
| `file` | string | The special level file this level was made from, without `.lev`: one of `files`. `""` for a level generated at random (rooms and corridors, a plain maze). The Rogue level is `rogue`, though the engine builds it without a file. |
| `role` | string | Only in the Quest: the hero's role, three lower-case letters (`val`): one of `roles`. |
| `rooms` | array | The special rooms of this level that the hero has seen. |

A room: `type` is one of `roomTypes`; `x`, `y` are the map column and row of its top-left floor
square (the same coordinates as the frame's cells), `w`, `h` its floor size. The walls are the ring
of squares around that rectangle.

## Rules

1. **`file` names the variant.** A level with random variants gives the one that was picked:
   `minetn-4`, `medusa-3`, `soko1-2`, `bigrm-7`. Quest files carry the role's file code: `Val-strt`,
   `Val-fila`. The Mines' filler levels are `minefill`. Vlad's Tower is `tower1`..`tower3`.
   The tutorial's levels are `tut-1`, `tut-2`.
2. **Nothing unseen.** A room is listed once the hero has seen any square of it, never before: an
   undiscovered vault or shop is not in the frame. `file`, `branch` and the numbers are always sent;
   they say nothing the status line and the Dungeon overview do not.
3. **Room types.** `throne`, `swamp`, `vault`, `beehive`, `morgue`, `barracks`, `zoo`, `delphi`,
   `temple`, `leprechaun`, `nest`, `anthole`, `shop` (every kind of shop), and `wiztower`: the Wizard's
   Tower on `wizard1`..`wizard3`, which is a region of the level and not a room of the level generator.
   Ordinary rooms are not listed.
4. **Old saves.** The variant number is stored with the level (`level.flags.sp_variant`). A level made
   by an engine from before this field gives the name without the number (`minetn`), which is not in
   `files`; treat it as the branch's ordinary level. The struct keeps its size and layout, so saves
   load both ways.
5. **Changes.** A new field is added without changing `v`. `v` changes only when the meaning of an
   existing field changes. New values are added to `level-info.json` by the script, never by hand.

The older top-level `branch` of `MAP_FRAME` (`main`, `mines`, `sokoban`, `knox`, `gehennom`) stays
as it is for the clients that read it. New code reads `level.branch`.

## Matching in the asset registry

A registry scene's `match` entries are compared like this, first hit wins:

1. `file` equal to an entry (`"castle"`, `"minetn-4"`).
2. `file` without its variant number equal to an entry (`"minetn"` matches `minetn-1`..`minetn-7`).
   For Quest files, the entry may use `x` for the role (`"x-strt"`).
3. `room:<type>` for a square inside one of `rooms`.
4. Otherwise the branch's ordinary scene, chosen by `branch`.
