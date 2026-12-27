# Auto-explore

The engine picks and takes one step at a time; the interface asks for the next one. So every step
is drawn, any key can end the walk, and all the rules stay in the engine (`src/whexplore.c`).

## ACTION

```json
{"a":"explore","mode":"walk","fresh":1,"items":0}
```

| Field | Meaning |
|---|---|
| `mode` | `walk` explore the level; `find` the walk is done: push a boulder, kick a locked door, else search the most promising place for 15 turns; `rest` search in place until healed |
| `fresh` | `1` when the player asked just now, left out for the steps after it |
| `items` | `1` stop when a new object or feature comes into view |

## EXPLORE

Sent once per ACTION, after the turn has passed and before `INTERACT`.

Going on (`on: true`): send the next ACTION with this `mode` (a `find` that opened a way becomes
`walk`), without `fresh`.

```json
{"on":true,"mode":"walk","turns":12,"goal":[31,7],"path":[[28,6],[29,7],[30,7],[31,7]]}
```

Stopped (`on: false`): `why`, and `at` / `n` (where, the name in the game's language) when there is one.
`again: true`: asking again goes on in spite of it.

| `why` | |
|---|---|
| `foe` | a monster that can follow has come into sight (`again`), or stands beside the hero (no `again`: it has to be dealt with). A `fresh` step means the player knows of everybody in sight: they do not stop the walk again until one is beside the hero. The walk keeps a square away from one that has not moved while there is another way |
| `hurt`, `trap`, `trapped`, `moved`, `level`, `hungry`, `lowhp` | what happened to the hero |
| `blocked` | `n` at `at` bars the only way on. `again`: asking again waits for it (somebody peaceful, a pet) or passes beside it; without it there is no room to pass |
| `tight` | what is left, or the way down, is behind the gap at `at`: a diagonal step between two rocks, which needs a pack of 600 or less. `over`: how much has to be put down |
| `shop`, `temple` | at its door; the walk does not go in |
| `item` | only with `items` |
| `blind`, `confused`, `hallu`, `swallowed`, `load`, `sokoban`, `place` | cannot explore now or here |
| `healed` | end of `rest` |
| `done` | everything that can be reached has been seen |
| `searched`, `nothing` | end of a `find` (it stops with `blocked` once when somebody who does not move bars the way to all other places to search): nothing found here; nothing left to try |

`done`, `searched`, `nothing` and `blocked` also carry

- `down`: stairs down are known;
- `next`: what could be done, `[{"k":"down"|"thing"|"boulder"|"door"|"search","x":,"y":,"turns":}]`. `thing`: no stairs
  down are known, and they may be under this object, which the hero has not stood on. `search` is
  chosen by the map as the hero knows it, never by what is hidden: doorways with nothing behind them
  first, then ends of corridors, then walls with blank map beyond, a wide blank before a narrow one. A round
  of 15 turns that found nothing leaves a tenth of a place's worth, so the next round goes elsewhere;
- `left`, `leftn`: objects and features seen and not walked to, nearest first, at most 12 of `leftn`:
  `{"x":,"y":,"g":glyph,"d":steps or -1,"n":name}`.

`note`: monsters that stand still and have just come into view, `[{"k":"slow","x":,"y":,"n":}]`; the walk goes
around them and does not stop.

## Level generation

An ordinary level of rooms and corridors is made so that its stairs (the branch staircase too) can be
reached without searching: hidden doors, hidden corridors and locked doors on the way between them are
opened, boulders in its corridors and objects on top of the stairs are moved. Everything off that way
stays hidden. Levels made from a file are not touched. `characterOptions.vanillaMaps: true` starts a game
without this; the choice is saved with the game.
