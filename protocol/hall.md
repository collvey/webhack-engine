# The end of a game, the score, and what a hero leaves behind

`src/end.c` (`really_done()`), `src/bones.c`, `win/headless/winheadless.c`.

## LAST_WORD

Sent once after a death, when the lists of the end (items, attributes, ...) have been told and **before anything is
written**. A `PROMPT_YN` follows it.

```json
{"grave":true,"mode":"normal"}
```

`grave`: dying here for good leaves a grave. `mode`: `normal`, `explore`, `debug`.

| Answer | |
|---|---|
| `y` (the default) | the hero is gone for good: grave, score, farewell |
| `n` | the engine stops (`EXIT`): no grave, no score, no entry in the logs |

A client that goes back to a save need not answer: nothing has been written while the question waits. Not asked when
the hero quits, escapes or ascends.

## GAME_SCORE

Once, when the game is over for good.

```json
{"points":1234,"cause":"killed by a gnome king","grave":"bonD0.5","dnum":0,"dlevel":5,"depth":5,"deepest":7,"turns":4210,"realtime":3600,"mode":"normal"}
```

`grave` is the name of the file in the data directory that holds the level with the hero's things and ghost, or `""`.

## Graves

- A hero who is gone for good always leaves one where the level can have it (stock NetHack: never above level 4, by
  luck below). It cannot on level 1, on the last level and the branch level of a dungeon, on most special levels, on a
  level with a magic portal, in the Elemental Planes, when swallowed, in explore mode, or in a debug game unless asked.
- One file for each level; a newer one takes the older one's place. The client keeps the older ones and decides which
  file lies in the data directory when a game runs.
- A level that is made for the first time takes its grave, if there is one, one time in three (`getbones()`).

## GRAVE

The level just entered has come from a grave.

```json
{"file":"bonD0.5","usable":true,"turn":812}
```

The engine has deleted the file. `usable` false: it was made by another version, and the level is an ordinary one.
