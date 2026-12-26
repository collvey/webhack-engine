/* WebHack: the pet the interface's avatar follows.
 *
 * One pet at a time, however many the hero has: the one it already follows,
 * for as long as that one is a pet; else the strongest on this level. It is
 * read each time the engine waits for a command (INTERACT "pet", see
 * protocol/pet.md) and changes nothing in the game.
 *
 * What the hero does not see is not told, but for one thing the avatar is
 * for: the direction to a pet that is out of sight on this level.
 *
 * A pet left on another level is not in memory, so its record is kept here.
 * The save file has no room for it: the interface keeps the record with the
 * save and hands it back ("restore") once the game is loaded, as it does for
 * full map vision.
 */
#include "hack.h"
#include "whpet.h"

static struct wh_petinfo pet;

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

/* a new pet to follow: the strongest here; one that eats before a minion */
static struct monst *
choose()
{
    struct monst *m, *best = (struct monst *) 0;

    for (m = fmon; m; m = m->nmon)
        if (followable(m)
            && (!best || (best->isminion && !m->isminion)
                || (best->isminion == m->isminion && m->m_lev > best->m_lev)))
            best = m;
    return best;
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

struct wh_petinfo *
wh_pet_update()
{
    struct monst *m = (struct monst *) 0;

    if (pet.id) {
        m = find_id(fmon, pet.id);
        if (!m) {
            struct monst *g = find_id(migrating_mons, pet.id);

            if (g) { /* fell or was sent to another level */
                pet.lev.dnum = g->mux, pet.lev.dlevel = g->muy;
                pet.away = TRUE;
            } else if (on_level(&pet.lev, &u.uz)) {
                pet.id = 0; /* it was here: dead, or a pet no longer */
            } else {
                pet.away = TRUE;
            }
        }
    }
    if (!pet.id) {
        (void) memset((genericptr_t) &pet, 0, sizeof pet);
        if ((m = choose()) == 0)
            return &pet;
        pet.id = m->m_id;
        pet.hp = m->mhp, pet.hpmax = m->mhpmax;
    }
    pet.seen = FALSE;
    pet.dir = -1;
    if (!m)
        return &pet;

    pet.away = FALSE;
    assign_level(&pet.lev, &u.uz);
    pet.seen = (m == u.usteed || canspotmon(m)) ? TRUE : FALSE;
    if (pet.seen)
        pet.hp = m->mhp, pet.hpmax = m->mhpmax;
    else
        pet.dir = octant(m->mx - u.ux, m->my - u.uy);
    pet.glyph = monnum_to_glyph(monsndx(m->data)) + GLYPH_PET_OFF;
    (void) strncpy(pet.name,
                   x_monnam(m, ARTICLE_NONE, (char *) 0,
                            (SUPPRESS_IT | SUPPRESS_INVISIBLE | SUPPRESS_SADDLE
                             | SUPPRESS_HALLUCINATION), FALSE),
                   sizeof pet.name - 1);
    pet.name[sizeof pet.name - 1] = '\0';
    return &pet;
}

void
wh_pet_action(line)
const char *line;
{
    unsigned id;
    int glyph, hp, hpmax, dnum, dlevel, n = 0;

    if (!strcmp(line, "forget")) {
        /* only one that is not here: a pet on this level is chosen again.
           It stays a pet; meeting it again, it can be followed again. */
        if (pet.id && pet.away)
            (void) memset((genericptr_t) &pet, 0, sizeof pet);
    } else if (sscanf(line, "restore %u %d %d %d %d %d %n", &id, &glyph, &hp,
                      &hpmax, &dnum, &dlevel, &n) == 6 && n > 0) {
        if (!dnum && !dlevel) /* it was on the hero's own level */
            dnum = u.uz.dnum, dlevel = u.uz.dlevel;
        if (!id || dnum < 0 || dnum >= MAXDUNGEON || dlevel < 1
            || dlevel > dungeons[dnum].num_dunlevs || !glyph_is_pet(glyph))
            return;
        (void) memset((genericptr_t) &pet, 0, sizeof pet);
        pet.id = id, pet.glyph = glyph, pet.hp = hp, pet.hpmax = hpmax;
        pet.lev.dnum = (xchar) dnum, pet.lev.dlevel = (xchar) dlevel;
        (void) strncpy(pet.name, line + n, sizeof pet.name - 1);
    }
}

/*whpet.c*/
