# What the hero's own menu points out

`INTERACT.self` carries, besides `acts`, two facts the interface uses to mark a row of the hero's menu
(`src/whinteract.c`, `wh_interact_json`):

```json
"self":{"acts":["search","rest"],"twoweap":false,"hands":true,"enhance":1,"trouble":"starving"}
```

| Field | Meaning |
|---|---|
| `enhance` | how many skills `#enhance` would let the hero advance now: practised enough **and** enough free skill slots (`can_advance()`, `src/weapon.c`). `0` when there is none |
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

A curse the hero has not recognized is not reported. Nothing is reported where prayer is sure to fail by what the
player can see: in Gehennom, and in the first 100 turns (the timeout starts at 300; a major trouble needs 200 or less). The field says only that prayer *can* fix the trouble, never that it is safe to pray:
the prayer timeout, Luck and alignment are hidden from the player and are not sent.
