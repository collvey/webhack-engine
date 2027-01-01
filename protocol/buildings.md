# Buildings: walls and doors as they stand

`built` in every `MAP_FRAME` (`win/headless/winheadless.c`, `wh_built_json`), for a client that draws
the map as buildings. NetHack picks a wall's symbol from the sides the hero has seen it from, and a
frame's cell shows only the topmost thing on its square. A client that chooses a tower, a post or a
doorway from those alone changes its mind while the hero looks around. `built` depends on the level,
not on how much of it has been seen.

```json
"built": { "v": 1, "size": [46, 9], "walls": ["....", "..6aaac.", …], "under": [[70, 13, 2371]] }
```

| Field | Meaning |
|---|---|
| `walls` | 21 rows of 80 characters, one per square; `.`: no wall or door, or none shown on the map yet. Otherwise a base-32 digit. The low four bits are the sides on which a wall goes on: 1 north, 2 east, 4 south, 8 west; 0 is a wall that stands alone. 16 is added when another corner, junction or wall end is on one of the eight squares around it. For a door, a doorway, iron bars or a raised drawbridge it is the way its wall runs: `5` north-south, `a` east-west. |
| `size` | How many wall squares the whole level has, and how many of them are not straight wall. |
| `under` (sent anew also when only this changes: a trap disarmed under an object) | `[x, y, glyph]` for each shown square whose cell is not terrain (the hero, a monster, an object): the terrain or the known trap below. |

- Only squares that the map already shows are listed, and a secret door is a wall.
- A wall has the symbol it gets once it was seen from every open square beside it, so a T junction is
  one from the start, before the hero has been on its other side. The cells' own glyphs are unchanged.
- An engine from before this sends no `built`.
