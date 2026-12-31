# What is known of an object in a menu

A `MENU_ITEM` that stands for an object (the pack, a container, things to pick up) carries, besides `text`, `glyph` and `wt`:

| Field | Meaning |
|---|---|
| `buc` | `blessed`, `uncursed` or `cursed`; left out while the hero does not know |
| `spe` | the enchantment of a weapon, a piece of armor or a ring, once known |
| `lit` | `true` while a lamp, a candle or a potion of oil burns |
| `ero` | how far a weapon, a piece of armor, a ball or a chain is rusty, corroded, burnt or rotted, the worse of the two kinds: 1, 2 (very) or 3 (thoroughly); left out when it is not. Damage and armor class are that much less, and so is the chance to hit with what a bow, a sling or a crossbow fires |
| `poison` | `true`: poisoned |
| `grease` | `true`: greased |

The text does not say all of it: NetHack leaves "uncursed" out of the name of a thing whose enchantment or charges are known (option `implicit_uncursed`), so without `buc` such a thing looks as if nothing were known. A hallucinating hero gets none of these.
