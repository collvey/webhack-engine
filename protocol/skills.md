# The skills panel

Everything `#enhance` knows, as data, and one action to advance the skill chosen (`src/whinteract.c`,
`wh_skills_json`; `src/weapon.c`, `wh_skill_*`).

| The client sends | The engine answers |
|---|---|
| query `{"q":"skills"}` on the LOOKAT channel | `SKILLS` with `"open":false`; takes no game time |
| `#enhance`, however it is given | `SKILLS` with `"open":true`, **once the client has sent the query at least once**; a client that never asks gets the game's own menu |
| action `{"a":"enhance","n":7}` | the skill is advanced if it still can be (`can_advance()`); takes no game time. The next `INTERACT` follows as after any action |

```json
{"open":false,"points":4,"list":[
  {"id":7,"k":"weapon","n":"long sword","g":1940,"r":2,"max":4,"at":86,"from":20,"need":80,"can":true,"use":true,
   "lv":[[1,0,-4,-2],[2,1,0,0],[3,2,2,1],[4,3,3,2]]}]}
```

| Field | Meaning |
|---|---|
| `points` | free skill slots; one comes with each experience level |
| `id` | the skill (`include/skills.h`) |
| `k` | `weapon`, `spell` (a school), `hands` (bare hands or martial arts), `two` (two weapons), `riding` |
| `n`, `g` | its name in the game's language; a glyph for its picture: the wielded weapon when it is of this skill, else an object that stands for it |
| `r`, `max` | level now and the role's limit: 1 Unskilled, 2 Basic, 3 Skilled, 4 Expert, 5 Master, 6 Grand Master |
| `at` | practice so far |
| `from`, `need` | practice at which this level began, and at which the next one opens |
| `can` | it can be advanced now: practice and slots suffice |
| `use` | used by what is in hand (or the hero is riding) |
| `sp` | schools only: the hardest spell of the school the hero knows; absent when there is none |
| `lv` | every level the hero can have: `[level, slots to reach it, to-hit, damage]`; for a school `[level, slots, failure % of sp]`, or `[level, slots]` without a known spell |

The bonuses are what `weapon_hit_bonus()`, `weapon_dam_bonus()` and `percent_success()` return with the level lent
for a moment. A two-weapon bonus counts the lesser of that skill and the weapon's own. Restricted skills are left out.
