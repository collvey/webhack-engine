/* The end of the free demo (whdemo.h, protocol/demo.md). Nothing of it is
 * saved with the game: a save made in the demo goes on in the whole game. */

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include "hack.h"
#include "whdemo.h"
#include "whtutorial.h"

static int levels = -1;      /* not asked yet */
static boolean asked = FALSE; /* the hero wanted down past the end */
static boolean told = FALSE;  /* the client knows the hero is past the end */

int
wh_demo_levels()
{
    if (levels < 0) {
#ifdef WH_NATIVE_TEST
        const char *s = nh_getenv("WH_DEMO_LEVELS");

        levels = s ? atoi(s) : 0;
#else
        levels = EM_ASM_INT({ return Module.demoLevels | 0; });
#endif
        if (levels < 0)
            levels = 0;
    }
    return levels;
}

/* Not in the demo: below its last level, in any branch but the two that are
   whole (what lies behind a portal further down is as deep or deeper). */
static boolean
past_end(lev)
d_level *lev;
{
    return (boolean) (wh_demo_levels() > 0 && !wh_tutorial
                      && lev->dnum != mines_dnum && lev->dnum != sokoban_dnum
                      && depth(lev) > wh_demo_levels());
}

boolean
wh_demo_stops_descent()
{
    d_level to;

    if (u.ux == sstairs.sx && u.uy == sstairs.sy && !sstairs.up) {
        assign_level(&to, &sstairs.tolev);
    } else {
        to.dnum = u.uz.dnum;
        to.dlevel = u.uz.dlevel + 1;
    }
    if (!past_end(&to))
        return FALSE;
    asked = TRUE;
    return TRUE;
}

char *
wh_demo_json()
{
    char buf[80];
    const char *at = 0;

    if (past_end(&u.uz)) {
        /* fell, was sent, or a game from the whole game: once per stay */
        if (!told)
            at = "beyond";
        told = TRUE;
    } else {
        told = FALSE;
        if (asked)
            at = "stairs";
    }
    asked = FALSE;
    if (!at)
        return (char *) 0;
    Sprintf(buf, "{\"at\":\"%s\",\"levels\":%d,\"depth\":%d}", at,
            wh_demo_levels(), (int) depth(&u.uz));
    return dupstr(buf);
}
