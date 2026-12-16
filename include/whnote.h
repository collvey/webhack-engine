/* WebHack-Steam#77: moments the effects pack wants that no message marks.
 *
 * wh_note() emits a NOTE event {id, glyph, text}: id names the moment
 * ("wish", "gift": a sacrifice gift), glyph the thing's glyph as the map would show it (-1 for none;
 * a glyph, not a name, so an unidentified item is not given away), text
 * what the player is shown (in the UI language). The client turns it into
 * an effects "achievement" event; nothing in the game changes.
 */
#ifndef WHNOTE_H
#define WHNOTE_H

/* winheadless.c */
extern void FDECL(wh_note, (const char *, int, const char *));
/* the same at a map square: NOTE {id, x, y, glyph, text} ("poly": an object
   a polymorph zap changed, where the hero can see it; "gaze": Medusa, whose
   gaze the hero reflects; "door-kick", "door-break", "kick-thump": what
   a kick hit; "trap-<kind>": a trap going off, text its name; "search":
   the player searching; "whistle", "magic-whistle" at the hero and
   "pet-called" at each pet it brings; WebHack-Steam#77 round 11).
   wh_note() ids without a square: "pray-pleased", "pray-upset",
   "pray-angry" (how a prayer went, before the god answers) */
extern void FDECL(wh_note_at, (const char *, int, int, int, const char *));

/* Achievements (WebHack-Steam): what a product's achievements are read from.
   PROGRESS {role, race, mode, achieve, conduct, quest, crowned, wishes,
   genocides, polypiles, gifts, deepest, dungeon, loc, qcalled}: "achieve" and "conduct" are the
   bits of the xlogfile fields of those names (topten.c), "quest" whether the
   leader has assigned the Quest, "deepest" the deepest level reached, "dungeon" the
   branch's name as dungeon.def has it ("The Gnomish Mines", "Sokoban"),
   "qcalled" whether the hero has reached the Quest portal level, "loc"
   the special level the hero is on ("minetn", "oracle", ... or ""). Sent
   whenever it changes. GAME_END {how, killer, mode, disgrace} once, when the
   game is over. NOTE "mon-stoned": a monster the hero turned to stone. */
extern void NDECL(wh_progress_emit);
extern void FDECL(wh_game_end, (int));

/* Things in flight and squares a detection shows (collvey/webhack-client#127,
   collvey/WebHack-Trailer#36). Nothing in the game changes.

   MISSILE {how, glyph, from:[x,y], cells:[[x,y],...], hit, launcher}: an
   object that flew over the map (tmp_at() with an object's glyph), in the
   order it was drawn. how: "throw" (the hero threw it), "fire" (the hero
   shot it from the wielded launcher), "mon" (a monster threw or shot it),
   "other" (kicked, or anything else); from: the thrower's square when known;
   hit: 1 it struck a monster (or the hero), 0 it missed one, absent when it
   met nobody (the last of cells is then where it stopped; with hit, the
   target's square); launcher: "bow", "crossbow", "sling" for "fire". It is sent
   before the next MAP_FRAME, or when the next missile starts (a volley).

   REVEAL {kind, cells:[[x,y],...]}: kind "secret": hidden doors, passages,
   traps and monsters a wand of secret door detection (or the spell) found,
   empty when it found none; "objects": the squares object detection marked;
   "light": the squares a light source lit (scroll, wand, spell). */
extern void FDECL(wh_missile_ctx, (int, int, int, int));
extern void FDECL(wh_missile_begin, (int));
extern void FDECL(wh_missile_cell, (int, int));
extern void NDECL(wh_missile_stop);
extern void FDECL(wh_missile_result, (int));
extern void FDECL(wh_missile_target, (int, int));
extern boolean NDECL(wh_missile_flying);
#define WH_MISSILE_THROW 1
#define WH_MISSILE_FIRE 2
#define WH_MISSILE_MON 3
/* EXPLODE {x, y, kind}: an explosion the hero sees, centred on <x,y> (it
   covers the 3x3 around it); kind: "dark", "noxious", "muddy", "wet",
   "magical", "fiery", "frosty". The engine draws and erases it before any
   MAP_FRAME, so this is all a client gets of it. */
extern void FDECL(wh_explode, (int, int, int));
extern void FDECL(wh_reveal_begin, (int));
extern void FDECL(wh_reveal_cell, (int, int));
extern void NDECL(wh_reveal_end);
#define WH_REVEAL_SECRET 1
#define WH_REVEAL_OBJECTS 2
#define WH_REVEAL_LIGHT 3

#endif /* WHNOTE_H */
