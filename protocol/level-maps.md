# The maps of other levels

What the hero remembers of the levels already visited, for the client's map (Tab). Two queries on the
LOOKAT channel: answered in place while the engine waits for a key, they take no game time and change
nothing (`src/whinteract.c`, `wh_levels_json`, `wh_level_map_json`).

| Query | Answer |
|---|---|
| `{"q":"levels"}` | `LEVELS {"levels":[{"dnum":0,"dlevel":3,"depth":3,"branch":"The Dungeons of Doom","here":true}, …]}` |
| `{"q":"levelmap","dnum":2,"dlevel":1}` | `LEVEL_MAP {"dnum":2,"dlevel":1,"depth":3,"branch":"The Gnomish Mines","cells":[[x,y,glyph,"ch"], …],"feat":[…],"stairs":[…],"ok":true}` |

- `dnum` and `dlevel` name a level; `depth` is the number the status line shows; `branch` is as in
  [`level-info.md`](level-info.md).
- `levels` has the hero's level (`here`) and every level that has been visited and not forgotten.
  Amnesia takes a level off the list, and so does a level that is gone for good.
- `cells` is the remembered map: terrain, traps and objects as last seen, no monsters. Blank squares are
  left out. `feat` and `stairs` are as in `INTERACT` ([`stairs.md`](stairs.md)).
- `"ok":false`, without `cells`: no such level, not visited, forgotten, or the hero is on it (its map is
  in `MAP_FRAME`).

The map comes from the level's own file, which is part of the save: it is there after loading a game, in
any browser. An engine from before this answers both queries with a `LOOKAT` for no square.
