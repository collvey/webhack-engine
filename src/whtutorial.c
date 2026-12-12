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
