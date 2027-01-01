# Altars: whose they are, what a sacrifice and a prayer come to

`src/pray.c` (`wh_offering()`, `wh_pray_to()`), by the rules of `dosacrifice()`, `can_pray()` and `prayer_done()`.

## The altar

`INTERACT.here[]` of the ground `"t":"altar"`, and the answer to `LOOKAT` of a square that shows an altar:

```json
"altar":{"god":"Huan Ti","own":"Chih Sung-tzu","r":"claim","odds":33}
```

| Field | Meaning |
|---|---|
| `god`, `own` | the altar's god, the hero's god |
| `r` | what the sacrifice of an ordinary fresh corpse comes to, below |
| `odds` | with `claim`: how many of a hundred turn the altar, `(level + 2) / (level + 8)` |
| `moloch` | an altar of Moloch (unaligned) |
| `high` | a high altar: Astral Plane, Moloch's Sanctum |
| `priest` | `here` only: turning it makes an enemy of the priest of this temple |

On the Astral Plane `LOOKAT` leaves `altar` out until the hero stands beside it, as far-look does not tell either.

| `r` | |
|---|---|
| `own` | goes to the hero's own god: soothes its anger, else mends the alignment, else shortens the wait for a prayer, else luck or a gift |
| `claim` | another god's altar: it becomes the hero's god's (luck +1), or fails to (luck -1). Also Moloch's, outside Gehennom |
| `convert` | another god's altar while the hero's alignment is negative: the **hero** goes over to that god, luck -3. Once in a game |
| `reject` | refused, and the hero's own god is angered (luck -5, alignment -5, wisdom -2): the hero has gone over once before, or it is Moloch's altar while the alignment is negative, or Moloch's in Gehennom |
| `wrath` | another god's high altar: its god strikes at once |

## A corpse

`here[]` of a corpse, and `foods[]` of a carried one, while the hero stands on an altar: `"offer":{"r":"anger","why":"pet"}`. `r` is as above, or

| `r` | |
|---|---|
| `none` | nothing happens |
| `anger` | a god is angered |
| `stain` | a chaotic hero's own race on a lawful or neutral altar: the altar turns chaotic |
| `demon` | a chaotic hero's own race on a chaotic altar or Moloch's: a demon lord may come |

| `why` | |
|---|---|
| `old` | dead for more than 50 turns |
| `race` | the hero's own race |
| `pet` | was a pet |
| `insult` | a unicorn of the altar's alignment |
| `rival` | a unicorn of another alignment on the hero's own altar: very welcome |
| `kin` | a unicorn of the hero's alignment on another god's altar: makes the alignment negative first, so `convert` or `reject` |

## A prayer

`INTERACT.self`: `god` is the god a prayer here goes to: the altar's when the hero stands on one, else `own`, the hero's. `praykind`, left out when there is nothing special:

| `praykind` | |
|---|---|
| `other` | another god's altar: that god never helps, and when the prayer fails it is the hero's **own** god who is angered |
| `hell` | Gehennom: the prayer still goes to `god`, who cannot help, and most often **Moloch** answers with his displeasure |
| `demon` | the hero has the form of a demon and `god` is not chaotic: no prayer is said |
| `undead` | the hero has the form of an undead and `god` is lawful: the god punishes |
