# What lies on a square

`LOOKAT` about a square that shows an object carries, besides the far-look text:

| Field | Meaning |
|---|---|
| `objs` | everything lying there, top first: `id`, `g` (glyph), `otyp`, `c` (class), `q`, `n` (its name as seen from afar) |
| `seen` | `false`: the square is out of sight, and this is what the hero saw there |
| `under` | what is under them: a trap the hero knows (`k":"trap`), stairs, an altar, a fountain … (`"k":"terrain"`), each with `g`, `cm` (defsym index) and `n` |

They are left out when the hero cannot know: the thing on top is no longer the one remembered, the square was never in view (an object only detected), a boulder hides the rest, hallucination.
