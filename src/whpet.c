/* WebHack: the pets the interface shows, one avatar each.
 *
 * Read each time the engine waits for a command (INTERACT "pets", see
 * protocol/pet.md); it changes nothing in the game. The pets keep the order
 * in which they came.
 *
 * What the hero does not see is not told, but for one thing the avatars are
 * for: the direction to a pet that is out of sight on this level.
 *
 * A pet left on another level is not in memory, so its record is kept here.
 * The save file has no room for it: the interface keeps the record with the
 * save and hands it back ("restore") once the game is loaded, as it does for
 * full map vision.
 */
#include "hack.h"
#include "whpet.h"

static struct wh_petinfo pets[WH_MAXPETS];
static int npets = 0;

static boolean
followable(m)
struct monst *m;
{
    return (boolean) (!DEADMONSTER(m) && m->mtame);
}

static struct monst *
find_id(list, id)
struct monst *list;
unsigned id;
{
    struct monst *m;

    for (m = list; m; m = m->nmon)
        if (m->m_id == id && followable(m))
            return m;
    return (struct monst *) 0;
}

static boolean
listed(id)
unsigned id;
{
    int i;

    for (i = 0; i < npets; i++)
        if (pets[i].id == id)
            return TRUE;
    return FALSE;
}

static void
drop(i)
int i;
{
    for (npets--; i < npets; i++)
        pets[i] = pets[i + 1];
}

/* the eighth of the compass <dx,dy> lies in, y growing downwards */
static int
octant(dx, dy)
int dx, dy;
{
    int ax = abs(dx), ay = abs(dy);

    if (ax * 12 < ay * 5) /* within 22.5 degrees of straight up or down */
        return dy < 0 ? 0 : 4;
    if (ay * 12 < ax * 5)
        return dx > 0 ? 2 : 6;
    return dx > 0 ? (dy < 0 ? 1 : 3) : (dy < 0 ? 7 : 5);
}

/* FALSE: it is a pet no longer */
static boolean
refresh(p)
struct wh_petinfo *p;
{
    struct monst *m = find_id(fmon, p->id);

    p->seen = FALSE;
    p->dir = -1;
    if (!m) {
        struct monst *g = find_id(migrating_mons, p->id);

        if (g) /* fell or was sent to another level */
            p->lev.dnum = g->mux, p->lev.dlevel = g->muy;
        else if (on_level(&p->lev, &u.uz))
            return FALSE; /* it was here */
        p->away = TRUE;
        return TRUE;
    }
    p->away = FALSE;
    assign_level(&p->lev, &u.uz);
    p->seen = (m == u.usteed || canspotmon(m)) ? TRUE : FALSE;
    if (p->seen || !p->hpmax)
        p->hp = m->mhp, p->hpmax = m->mhpmax;
    if (!p->seen)
        p->dir = octant(m->mx - u.ux, m->my - u.uy);
    p->glyph = monnum_to_glyph(monsndx(m->data)) + GLYPH_PET_OFF;
    (void) strncpy(p->name,
                   x_monnam(m, ARTICLE_NONE, (char *) 0,
                            (SUPPRESS_IT | SUPPRESS_INVISIBLE | SUPPRESS_SADDLE
                             | SUPPRESS_HALLUCINATION), FALSE),
                   sizeof p->name - 1);
    p->name[sizeof p->name - 1] = '\0';
    return TRUE;
}

int
wh_pets_update(list)
struct wh_petinfo **list;
{
    struct monst *m;
    int i, was;

    for (i = 0; i < npets;)
        if (refresh(&pets[i]))
            i++;
        else
            drop(i);
    was = npets;
    for (m = fmon; m && npets < WH_MAXPETS; m = m->nmon)
        if (followable(m) && !listed(m->m_id)) {
            /* fmon has the newest first */
            for (i = npets++; i > was; i--)
                pets[i] = pets[i - 1];
            (void) memset((genericptr_t) &pets[was], 0, sizeof pets[was]);
            pets[was].id = m->m_id;
            (void) refresh(&pets[was]);
        }
    *list = pets;
    return npets;
}

void
wh_pet_action(line)
const char *line;
{
    struct wh_petinfo *p;
    unsigned id;
    int i, glyph, hp, hpmax, dnum, dlevel, n = 0;

    if (sscanf(line, "forget %u", &id) == 1) {
        /* only one that is not here: a pet on this level would be back at
           once. It stays a pet, and is shown again when the hero meets it. */
        for (i = 0; i < npets; i++)
            if (pets[i].id == id && pets[i].away) {
                drop(i);
                break;
            }
    } else if (sscanf(line, "restore %u %d %d %d %d %d %n", &id, &glyph, &hp,
                      &hpmax, &dnum, &dlevel, &n) == 6 && n > 0) {
        if (!id || listed(id) || npets >= WH_MAXPETS || dnum < 0
            || dnum >= MAXDUNGEON || dlevel < 1
            || dlevel > dungeons[dnum].num_dunlevs || !glyph_is_pet(glyph))
            return;
        p = &pets[npets++];
        (void) memset((genericptr_t) p, 0, sizeof *p);
        p->id = id, p->glyph = glyph, p->hp = hp, p->hpmax = hpmax;
        p->lev.dnum = (xchar) dnum, p->lev.dlevel = (xchar) dlevel;
        (void) strncpy(p->name, line + n, sizeof p->name - 1);
    }
}

/*whpet.c*/
