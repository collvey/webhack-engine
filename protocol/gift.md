# What a first-time game begins with

`src/u_init.c` (`wh_parting_gift()`), called by `newgame()` once the hero and the pet are in place.

A game in `first-time` mode gives 5000 gold pieces and a blessed magic whistle. They are not in the pack: they lie in a
chest named **Parting Gift of the Gods** (诸神的饯行礼), in the room the game begins in, near the hero: below the
stairs or well to their side where the room allows it, so that the names of both can be read. The chest is not locked, has no trap, and is known to be unlocked; the whistle is
identified. A line says so after the welcome. Not in a `classic` game and not in a tutorial game.

`INTERACT` carries `"gift":[x,y]`, the chest's square, as long as the chest stands on this level and has not been
opened.

The gold counts as what the hero began with (`u.umoney0`), as it did in the purse: there are no points for it.
