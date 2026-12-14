/* WebHack tutorial game: see include/whtutorial.h. */

#include "hack.h"
#include "whtutorial.h"
#include "whnote.h"

boolean wh_tutorial = FALSE;

extern void NDECL(wh_reset_invlet); /* invent.c */

/* Levels 1 and 2 of the main dungeon are the two tutorial levels. */
const char *
wh_tutorial_level()
{
    if (!wh_tutorial || u.uz.dnum != 0)
        return (const char *) 0;
    if (u.uz.dlevel == 1)
        return "tut-1";
    if (u.uz.dlevel == 2)
        return "tut-2";
    return (const char *) 0;
}

/* What a 3.6.7 level file cannot say. */
void
wh_tutorial_level_made()
{
    struct trap *ttmp;
    struct obj *otmp;

    /* NetHack 5.0 marks the portals `seen = true`: they are the exits, and
       the engravings point at them */
    for (ttmp = ftrap; ttmp; ttmp = ttmp->ntrap)
        if (ttmp->ttyp == MAGIC_PORTAL)
            ttmp->tseen = 1;

    /* 5.0 gives a Monk leather gloves to wear instead of leather armour:
       body armour would spoil a Monk's martial arts */
    if (Role_if(PM_MONK))
        for (otmp = fobj; otmp; otmp = otmp->nobj)
            if (otmp->otyp == LEATHER_ARMOR) {
                otmp->otyp = LEATHER_GLOVES;
                otmp->owt = weight(otmp);
            }
}

/* The hero enters the tutorial with nothing: every lesson hands over what
   it needs (5.0 stashes the pack and the known spells for the same reason). */
void
wh_tutorial_strip_hero()
{
    struct obj *otmp;
    int i;

    while ((otmp = invent) != 0) {
        if (otmp->owornmask)
            setnotworn(otmp);
        freeinv(otmp);
        obfree(otmp, (struct obj *) 0);
    }
    for (i = 0; i < MAXSPELL + 1; i++)
        spl_book[i].sp_id = NO_SPELL;
    u.umoney0 = 0L;
    wh_reset_invlet(); /* invent.c: the first item picked up becomes 'a' */
    find_ac();
    update_inventory();
}

/* 5.0's tutorial_turn(): when the hero gets hungry, a food ration appears
   underfoot, once. (Starving afterwards cannot kill: see done() in end.c.) */
void
wh_tutorial_turn()
{
    static boolean fed = FALSE;
    struct obj *otmp;

    if (!wh_tutorial || fed || u.uhunger >= 148)
        return;
    fed = TRUE;
    otmp = mksobj_at(FOOD_RATION, u.ux, u.uy, FALSE, FALSE);
    if (otmp) {
        bless(otmp);
        newsym(u.ux, u.uy);
    }
    pline(_("Looks like you're getting hungry.  You'll starve to death, unless you eat something."));
    pline(_("Comestibles are eaten with 'e'."));
}

/* Leave the tutorial: tell the client, then shut down as at the end of any
   game, but with no tombstone, no score entry and nothing saved. */
void
wh_tutorial_exit()
{
    wh_note("tutorial-exit", -1, "");
    program_state.gameover = 1;
    clearlocks();
    exit_nhwindows((char *) 0);
    nh_terminate(EXIT_SUCCESS);
    /*NOTREACHED*/
}

/* collvey/webhack-engine#60: a hero who walks into lava is put back at the
 * way into the lesson that lava belongs to.
 *
 * NetHack 5.0 has no rule for this: there a hero without fire resistance
 * burns to death in the tutorial as anywhere else. Here nobody dies (done()
 * in end.c), which sent lava_effects() down the branch written for an amulet
 * of life saving: safe_teleds() to a random safe square of the level, often
 * inside a lesson the player had not reached.
 *
 * One row per stretch of lava: its rectangle and the square just inside the
 * lesson's door, both as written in the level file's MAP (level square =
 * map square + 3). */
static const struct wh_tut_lava {
    const char *level;
    xchar x1, y1, x2, y2; /* the lava */
    xchar ex, ey;         /* where the lesson is entered */
} wh_tut_lavas[] = {
    { "tut-1", 7, 15, 7, 15, 5, 11 },    /* Looking around: one square */
    { "tut-1", 47, 13, 49, 14, 47, 11 }, /* The ring of levitation: the pool to cross */
};
#define WH_TUT_OFF 3

/* trap.c lava_effects(): TRUE when the hero has been put back and nothing
   else is to happen (nothing burns: a later lesson needs the pack whole). */
boolean
wh_tutorial_lava()
{
    const char *lev = wh_tutorial_level();
    int i, mx = u.ux - WH_TUT_OFF, my = u.uy - WH_TUT_OFF;

    if (!lev)
        return FALSE;
    for (i = 0; i < SIZE(wh_tut_lavas); i++) {
        const struct wh_tut_lava *l = &wh_tut_lavas[i];
        int ex = l->ex + WH_TUT_OFF, ey = l->ey + WH_TUT_OFF;

        if (strcmp(lev, l->level) || mx < l->x1 || mx > l->x2
            || my < l->y1 || my > l->y2)
            continue;
        if (!isok(ex, ey) || !goodpos(ex, ey, &youmonst, 0))
            return FALSE; /* the way in is taken: fall back to the old rule */
        You(_("fall into the %s!"), hliquid(_("lava")));
        u.utrap = 0;
        u.utraptype = 0;
        teleds(ex, ey, FALSE);
        pline(_("In the tutorial the lava does not burn you: you are back at the start of this lesson.  Try again."));
        return TRUE;
    }
    return FALSE;
}
