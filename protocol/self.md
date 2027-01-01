# What the hero's own menu points out

`INTERACT.self` carries, besides `acts`, two facts the interface uses to mark a row of the hero's menu
(`src/whinteract.c`, `wh_interact_json`):

```json
"self":{"acts":["search","rest"],"twoweap":false,"hands":true,"enhance":1,"trouble":"starving","prayed":850,"odds":95}
```

| Field | Meaning |
|---|---|
| `enhance` | how many skills `#enhance` would let the hero advance now: practised enough **and** enough free skill slots (`can_advance()`, `src/weapon.c`). `0` when there is none |
| `prayed` | turns since the last prayer; `-1` none in this game; `-2` not known (a save from before this was kept) |
| `odds` | the chance in percent that a prayer now is heard, and fixes `trouble` if there is one; `0`: it is sure to fail |
| `god`, `own`, `praykind` | the god a prayer here goes to, the hero's own, and what is special about it: [altar.md](altar.md) |
| `trouble` | the **major** trouble a prayer would fix, the worst one first; left out when there is none. The test is the one prayer itself uses (`in_trouble()`, `src/pray.c`) |

`trouble` is one of:

| Word | The hero |
|---|---|
| `stoned` | is turning to stone |
| `slimed` | is turning into slime |
| `strangled` | is being strangled |
| `lava` | is stuck in lava |
| `sick` | is fatally ill, or has food poisoning |
| `starving` | is Weak from hunger or worse |
| `region` | stands in a poisonous cloud |
| `hit` | has critically few hit points: 5 or less, or at most 1/5 to 1/9 of the maximum, by experience level (`critically_low_hp()`) |
| `lycanthrope` | has lycanthropy |
| `collapsing` | is Overtaxed or worse, with more than 3 points of strength lost |
| `stuck` | is walled in on all sides |
| `levitation` | cannot take off a cursed item of levitation |
| `hands` | has no usable hands |
| `blindfold` | cannot take off a cursed blindfold |

A curse the hero has not recognized is not reported. No `trouble` is reported, and `odds` is `0`, where prayer is sure to fail: in Gehennom, in
the first 100 turns, with negative Luck or alignment, an angry god, or on another god's altar.

`odds` (`wh_prayer_odds()`, `src/pray.c`) does not look at the prayer timeout itself: it is the chance that a timeout set at
the last prayer (`rnz(350)`, more for the crowned and for demigods) has come down to what `can_pray()` allows: 200 with a major trouble, 100 with a
minor one, 0 without any. A trouble that is a curse counts as none, so that the number does not give it away. An
artifact given at an altar starts it anew and counts the same. A wish, which adds 50 to 149 turns, is not counted.
Only where `prayed` is `-2` is the timeout looked at, as there is no turn to reckon from.

The turn of the last prayer is kept in `u.uprayed`, which was the unused `u.uspare1`: saves keep their layout both ways.
