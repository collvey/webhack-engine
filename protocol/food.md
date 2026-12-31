# What eating a thing would do

`INTERACT` says, for everything the hero could eat now, what that would do **to this hero in this state**: the interface
shows it in the tooltip of "eat". Computed by `wh_food_facts()` at the end of `src/eat.c`, which mirrors `eatcorpse()`,
`cprefx()`, `cpostfx()`, `doeat()` and `fpostfx()`; it changes nothing and draws no random numbers.

```json
"self":{"hunger":2},
"foods":[{"l":"k","mon":160,"nut":100,"time":4,"after":1,"rot":14,"fx":[["poison",80],["+str",100]],"gain":["poison"]}],
"here":[{"k":"obj","eat":{"mon":160,"nut":100}}]
```

`self.hunger`: `0` Satiated, `1` not hungry, `2` Hungry, `3` Weak, `4` and more Fainting.

`foods` lists what is carried (`l`: its inventory letter), `here[].eat` is the same for a thing underfoot. What is
edible is `is_edible()`'s to say: a polymorphed hero's list differs from "everything of the food class".

| Field | Meaning |
|---|---|
| `mon` | whose flesh it is (`mons[]` index): a corpse, a glob, a tin whose contents are known; `-1` none |
| `nut` | nutrition left in it; `-1` not known (a tin) |
| `time` | turns to eat it; `-1` not known (a tin has to be opened first) |
| `after` | the hunger state after a whole meal of it, numbered as `self.hunger`; `-1` not known |
| `rot` | chance in percent of a rotten bite (confusion, blindness or fainting, and less nutrition); for a corpse, one in seven of the meals that are neither `tainted` nor make the hero `sick`, `acid` or `poison` first: 14 for a fresh one, about 4 for what a zombie leaves (100 turns old when it falls) |
| `fx` | `[key, chance in percent]`; a key with `+` is good news, any other is a warning |
| `gain` | intrinsics it can give that the hero lacks, by the keys of the client's `corpseFood.json`, which has the chances |

Warnings: `stone` `rider` `slime` `tainted` `choke` (deadly), `acid` `poison` `sick` `cannibal` `pet` `monk` `were` `stun`
`mimic` `slow` `poly` `disenchant` `hallu` `vomit` `sleep` `strLoss` `hurt` `greasy` `tinCursed`; `tinUnknown` and
`eggUnknown` say that the hero does not know what is in it. Good: `+unstone` `+newt` `+wraith` `+invisible` `+fast`
`+lizard` `+nurse` `+brain` `+str` `+heal` `+unwere` `+unblind` `+unsick`.

A resistance the hero has removes the warning. A curse, a tin's contents or an egg's kind that the hero does not know is
not given away: the chances are then those of an uncursed thing. The age of a corpse **is** used, as blessed food
detection would.
