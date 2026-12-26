# The pet avatars: INTERACT `pets`, ACTION `pet`

`INTERACT.pets` lists the hero's pets in the order in which they came, at most
24 (`src/whpet.c`):

| field | |
| --- | --- |
| `id`, `g`, `n` | monster id, pet glyph, name in the game's language |
| `hp`, `max` | as the hero last saw them |
| `dir` | only when it is on this level and out of sight: 0..7 = N NE E SE S SW W NW from the hero |
| `away` | only when it is on another level: `dnum`, `dlevel`, `depth`, and `branch` (true: in another dungeon branch) |

With neither `dir` nor `away` the hero sees or senses it.

`{"a":"pet","line":"forget <id>"}` takes a pet that is away off the list. It
takes no time and leaves the pet as it is; it is listed again when the hero is
on its level.

`{"a":"pet","line":"restore <id> <g> <hp> <max> <dnum> <dlevel> <name>"}` after
loading a save, once for each pet left on another level: these records are not
in the save file, the interface keeps them with the save.
