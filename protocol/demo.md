# The end of the free demo

The client sets `Module.demoLevels = 10` before `main()` (the worker: `INIT` option `demoLevels`) and
the main dungeon ends at level 10. The Gnomish Mines and Sokoban are whole. Not set, or 0: the whole
game. It is never saved with the game, so a save made in the demo goes on in the whole game.

## DEMO

Sent before `INTERACT`, when the engine waits for a command.

```json
{"at":"stairs","levels":10,"depth":10}
```

| `at` | |
|---|---|
| `stairs` | the hero wanted down from the last level, by stairs, a ladder, or a hole or trap door entered on purpose. Nothing happened and no time passed; the game goes on |
| `beyond` | the hero is below the last level: fell, was teleported, dug, or the save was made in the whole game. Once per stay. The client ends play here; the engine goes on answering, so that the game can be saved |

A fall is not stopped at the last level: it is often a way out of a fight.
