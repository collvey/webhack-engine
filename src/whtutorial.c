/* WebHack tutorial game: see include/whtutorial.h. */

#include "hack.h"
#include "whtutorial.h"
#include "whnote.h"

boolean wh_tutorial = FALSE;

/* The foe of the first fight (station 11), by the square it never leaves:
   map (23,15) of tut-1.des. See wh_tutorial_foe() at the end of the file. */
#define WH_TUT_FOE_X (23 + 3)
#define WH_TUT_FOE_Y (15 + 3)
/* The wolf behind the bars of station 17: map (29,2). */
#define WH_TUT_WOLF_X (29 + 3)
#define WH_TUT_WOLF_Y (2 + 3)
static boolean wh_tut_foe_missed = FALSE;
static boolean wh_tut_fed = FALSE; /* wh_tutorial_turn(): the ration, once */

/* collvey/webhack-engine#61: a tutorial game can be saved. What makes a game
   a tutorial game is not in any level or object: this flag and the two
   things remembered above. They travel in spare bits of u.uevent (you.h):
   written just before the hero is saved, read back just after. The two
   levels, the frozen foes and the hero's pack are saved as in any game. */
/* the three bits must fit in the word u.uevent already was, or every save
   made before would be read wrongly */
typedef char wh_uevent_still_one_word[sizeof(struct u_event) == sizeof(unsigned) ? 1 : -1];

void
wh_tutorial_to_save()
{
    u.uevent.wh_tutorial = wh_tutorial ? 1 : 0;
    u.uevent.wh_tut_fed = wh_tut_fed ? 1 : 0;
    u.uevent.wh_tut_missed = wh_tut_foe_missed ? 1 : 0;
}

void
wh_tutorial_from_save()
{
    wh_tutorial = u.uevent.wh_tutorial ? TRUE : FALSE;
    wh_tut_fed = u.uevent.wh_tut_fed ? TRUE : FALSE;
    wh_tut_foe_missed = u.uevent.wh_tut_missed ? TRUE : FALSE;
}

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

    /* the foe of the first fight stands still and takes exactly three hits
       (below); it is awake, so that it does not look like scenery */
    wh_tut_foe_missed = FALSE;
    if (!strcmp(wh_tutorial_level(), "tut-1")) {
        struct monst *foe = m_at(WH_TUT_FOE_X, WH_TUT_FOE_Y);

        if (foe) {
            foe->mhp = foe->mhpmax = 3;
            foe->msleeping = 0;
            foe->mcanmove = 0; /* with mfrozen 0: for good */
            foe->mfrozen = 0;
            foe->mpeaceful = 0;
        }
        /* The wolf behind the bars of station 17 is a target to fire at
           from its own row. Asleep it could be woken (a kicked door is
           enough) and wander off the row, and then every rock flew past
           it without a word (collvey/webhack-client#120). It stays put. */
        foe = m_at(WH_TUT_WOLF_X, WH_TUT_WOLF_Y);
        if (foe) {
            foe->msleeping = 0;
            foe->mcanmove = 0;
            foe->mfrozen = 0;
        }
    }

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
    struct obj *otmp;

    if (!wh_tutorial || wh_tut_fed || u.uhunger >= 148)
        return;
    wh_tut_fed = TRUE;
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

/* collvey/webhack-engine#59: the first fight teaches what a hit, a miss and
 * a kill look like, so it goes the same way for every hero: two blows land,
 * the third misses, the fourth kills. The foe cannot move or strike back,
 * and nothing but a blow in melee touches it (a thrown dagger, a kick, a
 * spell or a wand all miss), so the lesson cannot be skipped or spoilt.
 *
 * The foe is known by its square, which it never leaves, and the count is
 * kept in its hit points (3, 2, 1) so that it needs no bookkeeping of its
 * own beyond "has the miss happened yet". */
boolean
wh_tutorial_foe(mtmp)
struct monst *mtmp;
{
    const char *lev;

    if (!wh_tutorial || !mtmp || mtmp == &youmonst)
        return FALSE;
    lev = wh_tutorial_level();
    if (!lev || strcmp(lev, "tut-1") || mtmp->mx != WH_TUT_FOE_X
        || mtmp->my != WH_TUT_FOE_Y || mtmp->mtame)
        return FALSE;
    /* It is known by its square alone. Being attacked frees a helpless
       monster one time in ten (find_roll_to_hit(), thitmonst()); whatever
       else might, it stays put for as long as it is the foe. */
    mtmp->mcanmove = 0;
    mtmp->mfrozen = 0;
    mtmp->msleeping = 0;
    return TRUE;
}

/* uhitm.c, once per blow in melee: does this one land? */
boolean
wh_tutorial_foe_hit(mtmp)
struct monst *mtmp;
{
    if (mtmp->mhp > 1)
        return TRUE; /* the first two blows */
    if (!wh_tut_foe_missed) {
        wh_tut_foe_missed = TRUE;
        return FALSE; /* the third */
    }
    return TRUE; /* the fourth, and any after it */
}

/* uhitm.c hmon_hitmon(): what a blow that landed takes off: one hit point
   while the foe has more than one, then all that is left */
int
wh_tutorial_foe_damage(mtmp)
struct monst *mtmp;
{
    return (mtmp->mhp > 1) ? 1 : mtmp->mhp;
}
