# Inside a monster

While a monster holds the hero inside it, `INTERACT` (`src/whinteract.c`, `json_engulf`) says which one, besides `"swallowed":true` and `"def":{"at":"engulf"}`:

```json
"engulf":{"n":"purple worm","id":412,"g":115,"hp":61,"max":70,"harm":"digest","soon":true}
```

| Field | Meaning |
|---|---|
| `n` | its name; the game tells it to the blind too |
| `id`, `g` | its `m_id` and its monster number (a plain monster glyph) |
| `hp`, `max` | its hit points, hurt or not |
| `harm` | what being inside does (its engulfing attack): `digest`, `acid`, `blind`, `cold`, `shock`, `fire`, `disease`, `fog`, `debris` |
| `soon` | `digest` only: the hero dies of it within two of its turns, when the messages say "thoroughly" and "utterly" |

A hallucinating hero gets `n` alone, another name each time.

An `attack` in any direction hits it, always. `ESTIMATE` answers a `melee` question about the hero's own square with the numbers for that blow.
