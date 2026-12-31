# A monster held in a trap: INTERACT `adj[].held`

A neighbouring monster the hero can see, held in a trap the hero can work on
with `#untrap`, carries which trap that is, and has `untrap` among its `acts`:

```
{"dx":1,"dy":0,"k":"hostile","n":"ogre",...,"held":{"t":5,"n":"bear trap"},"acts":["attack","chat","kick","untrap","look"]}
```

| field | |
| --- | --- |
| `t` | the kind of trap (`include/trap.h`): 5 bear trap, 18 web, 11 pit, 12 spiked pit |
| `n` | its name in the game's language |
| `stone` | true: a cockatrice or chickatrice in a pit, and no gloves on. Pulling it out turns the hero to stone |

Far-look says the same of the monster ("trapped in a bear trap"). Left out while
the hero is stuck in a trap: `#untrap` refuses then.

`{"a":"untrap","dx":1,"dy":0}` is NetHack's own `#untrap` in that direction
(`src/trap.c`): a bear trap or a web is taken off the monster, out of a pit it is
pulled. A hostile monster is usually grateful and becomes peaceful, but not a
mindless one, a human, or one the hero trapped. A failed try can hurt the monster
(bear trap) or catch the hero as well (web).
