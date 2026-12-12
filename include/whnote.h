/* WebHack-Steam#77: moments the effects pack wants that no message marks.
 *
 * wh_note() emits a NOTE event {id, obj?, text?}: id names the moment
 * ("wish"), obj is the English base object name (the client finds its tile
 * by it), text what the player is shown (in the UI language). The client
 * turns it into an effects "achievement" event; nothing in the game changes.
 */
#ifndef WHNOTE_H
#define WHNOTE_H

/* winheadless.c */
extern void FDECL(wh_note, (const char *, const char *, const char *));

#endif /* WHNOTE_H */
