# The pet avatar: INTERACT `pet`, ACTION `pet`

One pet is followed, however many the hero has (`src/whpet.c`): the same one
for as long as it is a pet, else the strongest pet on the level.

`INTERACT.pet` is `null`, or

| field | |
| --- | --- |
| `id`, `g`, `n` | monster id, pet glyph, name in the game's language |
| `hp`, `max` | as the hero last saw them |
| `dir` | only when it is on this level and out of sight: 0..7 = N NE E SE S SW W NW from the hero |
| `away` | only when it is on another level: `dnum`, `dlevel`, `depth`, and `branch` (true: in another dungeon branch) |

With neither `dir` nor `away` the hero sees or senses it.

`{"a":"pet","line":"forget"}` stops following a pet that is away. It takes no
time and leaves the pet as it is; the next pet on the level is followed.

`{"a":"pet","line":"restore <id> <g> <hp> <max> <dnum> <dlevel> <name>"}` after
loading a save: the record of a pet left on another level is not in the save
file, the interface keeps it with the save. `0 0` for the level: it was on the
hero's own level (which of several pets here is followed is not saved either).
