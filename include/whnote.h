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

#endif /* WHNOTE_H */
