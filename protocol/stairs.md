# Where stairs lead

`INTERACT` carries `stairs`: every staircase and ladder of this level that the hero has seen, with the
dungeon branch on its other side (`src/whinteract.c`, `json_stairs`). A level with a branch staircase
has two ways down (the Gnomish Mines, levels 2 to 4) or two ways up (Sokoban) that look the same on
the map; this tells them apart.

```json
"stairs":[{"x":12,"y":5,"up":false,"to":"The Gnomish Mines"},{"x":61,"y":14,"up":false,"to":"The Dungeons of Doom"}]
```

| Field | Meaning |
|---|---|
| `x`, `y` | the square |
| `up` | `true` for a way up, `false` for a way down |
| `to` | the branch it leads to, by the name in `dat/dungeon.def`: one of `branches` in `level-info.json`. The same branch as the level's own for ordinary stairs. The way up from level 1 says `The Elemental Planes`: it leaves the dungeon |

An unseen staircase is not listed (the rule of `feat`). Engines from before this field leave it out.
