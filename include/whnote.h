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

#endif /* WHNOTE_H */
