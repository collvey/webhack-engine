/* WebHack#18: map positions (getpos) from a touch/mouse client.
 *
 * The headless port has no mouse, so getpos() could only be answered from the
 * keyboard; a tap on the map arrived as movement keys that just moved the
 * getpos cursor, and touch players were stuck in the prompt.
 *
 * getpos() now brackets its loop with wh_getpos_begin()/wh_getpos_end(), which
 * emit a GETPOS event {active, prompt, goal, x, y, valid} so the client knows a
 * position is wanted. The client answers a tap with one INPUT keycode
 *     WH_CLICK_KEYCODE_BASE + (y << 8) + x
 * and nh_poskey() returns it as a CLICK_1 at <x,y>, which getpos() accepts
 * exactly like a vanilla mouse click (do_name.c: "a mouse click event").
 */
#ifndef WHGETPOS_H
#define WHGETPOS_H

#define WH_CLICK_KEYCODE_BASE 0x20000
#define WH_IS_CLICK_KEYCODE(k) \
    ((k) >= WH_CLICK_KEYCODE_BASE && (k) < WH_CLICK_KEYCODE_BASE + 0x10000)
#define WH_CLICK_KEYCODE_X(k) (((k) - WH_CLICK_KEYCODE_BASE) & 0xFF)
#define WH_CLICK_KEYCODE_Y(k) ((((k) - WH_CLICK_KEYCODE_BASE) >> 8) & 0xFF)

/* winheadless.c */
extern void FDECL(wh_getpos_begin, (const char *, int, int, BOOLEAN_P));
extern void NDECL(wh_getpos_end);

#endif /* WHGETPOS_H */
