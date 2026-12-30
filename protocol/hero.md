# The hero's page

Everything about the hero in one answer (`src/whinteract.c`, `wh_hero_json`): query `{"q":"hero"}` on the LOOKAT
channel, answer `HERO`. It takes no game time and changes nothing.

What the game keeps to itself about the hero's body and soul (nutrition, luck, the prayer timeout, how long an effect
lasts) is told. What an item the hero has **not identified** does is not: that would name the item. Such a source is
left out, and when it is the only one, the property is left out too.

| Field | Meaning |
|---|---|
| `name`, `title`, `role`, `race` | in the game's language; `rolec`, `racec`: fixed codes (`Sam`, `Hum`); `female` 0/1 |
| `form`, `formt`, `mh`, `mhmax` | only while polymorphed: the creature, turns left, its hit points |
| `xl`, `xp`, `xpfrom`, `xpnext` | level, experience, where this level began, where the next begins (0: there is none) |
| `hp`, `hpmax`, `pw`, `pwmax`, `ac`, `turn` | |
| `deepest`, `deaths` | deepest level reached; how often the hero died and came back |
| `attr[]` | `id` (`str` `int` `wis` `dex` `con` `cha`), `v` as the status line writes it, `n` now, `base` without items, `peak` the best it was (below it: drained), `max` the race's limit, `ex` practice (above 0: may rise; below: may fall; always 0 for `int` and `cha`) |
| `food`, `hs`, `food20` | nutrition, hunger state (`include/you.h` SATIATED 0 …), nutrition used in 20 turns |
| `wt`, `cap`, `load` | weight carried and what can be carried unburdened, burden 0–5 |
| `align`, `align0`, `record` | alignment now and at the start (1, 0, -1), alignment record |
| `luck`, `luckitem` | luck -13…13, and the part from a luck item |
| `gods[]` | lawful, neutral, chaotic |
| `anger`, `pray`, `prayed`, `odds`, `crowned` | the god's anger, prayer timeout, turns since the last prayer (-1 never, -2 unknown), chance in percent that a prayer works now, title given by the god 1–3 |
| `props[]` | `p`: the property (`include/prop.h`); `src`: `role`, `race`, `gained`, `form`, `item`; `by`: names of the items; `t`: turns left; `off`: held back by something; `lv`: 2 for very fast, or the gods' protection |
| `lycan` | the creature the hero turns into |
| `innate[]` | what role (0) and race (1) give: `[property, level, race]` |
| `speed`, `hit`, `dam` | movement of the hero's form (12 is normal), to-hit and damage from attributes |
| `hitinc`, `daminc`, `mc` | bonuses from rings and the like, magic cancellation 0–3; only when everything worn is identified |
| `armor[]` | what is worn: `g` glyph, `n` name, `ac` when its enchantment is known |
| `conduct` | how often each voluntary challenge was broken (0: kept) |
| `kills`, `deeds[]` | creatures dead in this game; `sokoban` `mines` `medusa` `bell` `gehennom` `candelabrum` `book` `amulet` |

Skills: [skills.md](skills.md).
