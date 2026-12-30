# Travel: a click on the map

The interface does not know what the hero can cross; the game does. It says which square was clicked,
the engine takes one step of the travel command's way (`_`, `findtravelpath()`), and the interface
asks for the next one. So every step is drawn and any key can end the walk.

## ACTION

```json
{"a":"travel","dx":5,"dy":-1,"fresh":1}
```

`dx`, `dy`: the square, from the hero's. `fresh`: `1` for the click, left out for the steps after it.

- A square next to the hero is the direction key, whatever is on it: a door opens, a boulder is pushed, a
  monster is attacked, lava is lava. One exception: a slant that a door does not let through is walked
  around the corner, when there is a way.
- Farther off, the rules of travel hold: around known traps; water and lava only for a hero who
  levitates, flies or clings; no pushing and no opening on the way. A way without closed doors and
  boulders is taken before one with, and the walk stops in front of those.
- The last step is the direction key again, so a trap, a door, a boulder or a monster that was clicked is
  walked into, and a wall or iron bars are walked against. Only water and lava end the walk at their edge.
- A click is an order: a square that does not let the hero in is tried all the same, and the game says why
  not ("You cannot pass through the bars."), as with its option `mention_walls`.
- A square nothing is known of is walked towards.
- No way there: to the nearest place in sight, as travel does.

## TRAVEL

Sent once per ACTION, after the turn has passed and before `INTERACT`.

```json
{"on":true,"path":[[28,6],[29,7]]}
```

`on: true`: send the next ACTION for the same square, without `fresh`. `path`: the way still to go (one square when
the walk only goes as near as it can). `on: false`: arrived, nothing more to do, or the hero is not where the step
led (it was blocked, a trap, a new level).
What else ends a walk (a monster in sight, a wound) is up to the interface.
