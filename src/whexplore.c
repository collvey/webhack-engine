/* WebHack: auto-explore, one step at a time. See include/whexplore.h,
 * protocol/explore.md and the design page "自动探索方案".
 *
 * Every decision here is made from what the hero knows: the glyphs the map
 * remembers, squares seen (levl[][].seenv), monsters that can be spotted,
 * traps already found. The one look at the real level is the doorway of a
 * shop or temple the hero is about to enter, where the game greets the hero
 * anyway.
 *
 * What is remembered between steps (locked doors, monsters that stand still,
 * squares searched) is kept for the current level in memory only: after a
 * restore it is found again by walking. Nothing is added to the save file but
 * one bit, the choice of level generation.
 */

#include "hack.h"
#include "whexplore.h"
#include "whinteract.h"

#define WH_ISMAP(x, y) isok(x, y)
#define SEARCH_TURNS 15   /* in one place, before the player is asked again */
#define MAXFOES 60
#define MAXWHY 24

boolean wh_vanilla_maps = FALSE;

void
wh_explore_to_save()
{
    u.uevent.wh_vanilla_maps = wh_vanilla_maps ? 1 : 0;
}

void
wh_explore_from_save()
{
    wh_vanilla_maps = u.uevent.wh_vanilla_maps ? TRUE : FALSE;
}

/* ------------------------------------------------------------------------
 * Text buffer
 * ------------------------------------------------------------------------ */

struct xb {
    char *p;
    size_t n, cap;
};

static void
xb_put(struct xb *b, const char *s)
{
    size_t l = strlen(s);

    if (b->n + l + 1 > b->cap) {
        while (b->n + l + 1 > b->cap)
            b->cap = b->cap ? b->cap * 2 : 1024;
        b->p = (char *) realloc((genericptr_t) b->p, b->cap);
    }
    (void) memcpy(b->p + b->n, s, l + 1);
    b->n += l;
}

static void
xb_xy(struct xb *b, const char *pre, int x, int y)
{
    char t[64];

    Sprintf(t, "%s[%d,%d]", pre, x, y);
    xb_put(b, t);
}

static void
xb_str(struct xb *b, const char *s)
{
    char t[8];

    xb_put(b, "\"");
    for (; s && *s; s++) {
        if (*s == '"' || *s == '\\')
            t[0] = '\\', t[1] = *s, t[2] = '\0';
        else if ((unsigned char) *s < 0x20)
            t[0] = ' ', t[1] = '\0';
        else
            t[0] = *s, t[1] = '\0';
        xb_put(b, t);
    }
    xb_put(b, "\"");
}

/* ------------------------------------------------------------------------
 * Memory of the level
 * ------------------------------------------------------------------------ */

#define SLOW_NEAR 1 /* keep a square away */
#define SLOW_ON 2   /* never attacks by itself: only its own square */
#define SLOW_SOFT 3 /* a foe that has not moved: a square away while there is
                       another way, else up to it (the walk stops beside it) */

static struct {
    boolean valid;
    d_level lev;
    char locked[COLNO][ROWNO];  /* a door that turned out to be locked */
    char given[COLNO][ROWNO];   /* could not be reached: not a goal again */
    char slow[COLNO][ROWNO];    /* SLOW_*: a monster that stays there */
    short who[COLNO][ROWNO];    /* what kind it is, + 1 */
    int waits, wx, wy;          /* asked again for the one at <wx,wy> */
    boolean close;              /* the player has asked to pass beside them */
    char noted[COLNO][ROWNO];   /* the thing shown here has been told */
    char kicks[COLNO][ROWNO];
    char down[COLNO][ROWNO];    /* stairs down seen here: a thing may lie on them now */
    uchar searched[COLNO][ROWNO];
    boolean shutin;             /* told who bars the way to other places to search */
    char room[MAXNROFROOMS * 2 + 4]; /* this shop or temple has been told */
} L;

/* squares the hero has stood on, for every level of this session */
static uchar been[128][COLNO][(ROWNO + 7) / 8];

/* foes seen on this level. ok: the player has asked to go on with it in sight;
   still: it has not moved since it was first seen */
static struct { unsigned id; int x, y; boolean ok, still; } foes[MAXFOES];
static int nfoes;

static struct {
    boolean active;      /* a step was taken; its answer is due */
    int mode;
    boolean items;       /* stop for new objects */
    char why[MAXWHY];    /* the answer is already known */
    int ax, ay;          /* where the reason is, 0 none */
    char name[BUFSZ];
    boolean again;       /* asking once more goes on */
    int fx, fy, tx, ty;  /* the step: from, to */
    int hp, hs;          /* hit points and hunger before it */
    boolean trapseen;    /* a trap was known at <tx,ty> */
    d_level lev;
    int gx, gy;          /* the goal of the walk */
    int stuck, wait;
    boolean strug;       /* asked again while trapped: work free */
    int sx, sy, sleft;   /* searching at <sx,sy> */
    boolean found;       /* searching opened a way on */
    long turns, t0;      /* turns this run has taken */
    boolean okhungry, oklowhp; /* told, and asked again: also while there is
                                  nothing to walk to and no turn passes */
    char lastwhy[MAXWHY]; /* the last refusal, and when */
    long lastmoves;
} S;

static short dist[COLNO][ROWNO];
static coord from[COLNO][ROWNO];
static char avoid[COLNO][ROWNO];
static boolean pushing; /* boulders may be walked into */
static boolean lighter; /* as if the pack were light enough for narrow gaps */

static int
CM(int x, int y)
{
    int g = levl[x][y].glyph;

    return glyph_is_cmap(g) ? glyph_to_cmap(g) : -1;
}

static boolean
unseen(int x, int y)
{
    return (isok(x, y) && CM(x, y) == S_stone && !levl[x][y].seenv);
}

static boolean
is_boulder(int x, int y)
{
    int g = levl[x][y].glyph;

    return (glyph_is_object(g) && glyph_to_obj(g) == BOULDER);
}

static boolean
is_thing(int x, int y)
{
    int g = levl[x][y].glyph;

    return (glyph_is_object(g) || glyph_is_statue(g)) && !is_boulder(x, y);
}

static boolean
closed_dr(int x, int y)
{
    int c = CM(x, y);

    return (c == S_vcdoor || c == S_hcdoor);
}

static boolean
any_dr(int x, int y)
{
    int c = CM(x, y);

    return (closed_dr(x, y) || c == S_vodoor || c == S_hodoor
            || c == S_ndoor);
}

static boolean
corridor(int x, int y)
{
    int c = CM(x, y);

    return (c == S_corr || c == S_litcorr);
}

static boolean
is_feature(int x, int y)
{
    int c = CM(x, y);

    return (c == S_altar || c == S_throne || c == S_sink || c == S_fountain
            || c == S_grave);
}

/* a shop or temple the hero is outside of: 0, SHOPBASE or TEMPLE */
static int
private_room(int x, int y)
{
    char *r;

    if ((r = in_rooms(x, y, SHOPBASE)) != 0 && *r && !index(u.urooms, *r))
        return SHOPBASE;
    if ((r = in_rooms(x, y, TEMPLE)) != 0 && *r && !index(u.urooms, *r))
        return TEMPLE;
    return 0;
}

/* the shop or temple of the door <x,y>: a door between two rooms belongs to
   both, so the first room is not always the one */
static int
room_index(int x, int y)
{
    char *r = in_rooms(x, y, SHOPBASE);

    if (!r || !*r)
        r = in_rooms(x, y, TEMPLE);
    return (r && *r && *r < (int) sizeof L.room) ? *r : 0;
}

/* may the walk stand here, going by the map */
static boolean
walkable(int x, int y)
{
    int c = CM(x, y);

    if (is_boulder(x, y))
        return pushing;
    if (is_thing(x, y))
        ;
    else if (c < 0)
        return FALSE;
    else if (closed_dr(x, y)) {
        if (L.locked[x][y])
            return FALSE;
    } else if (!(any_dr(x, y) || corridor(x, y) || is_feature(x, y)
                 || c == S_room || c == S_darkroom || c == S_upstair
                 || c == S_dnstair || c == S_upladder || c == S_dnladder
                 || c == S_ice || c == S_vodbridge || c == S_hodbridge))
        return FALSE;
    /* past the door of a shop or temple only the player goes */
    if (!IS_DOOR(levl[x][y].typ) && private_room(x, y))
        return FALSE;
    return TRUE;
}

/* a square next to something never seen */
static boolean
frontier(int x, int y)
{
    int i, j;

    if (!walkable(x, y) || L.given[x][y])
        return FALSE;
    /* the doorway of a shop or temple: once, to be told of it */
    if (IS_DOOR(levl[x][y].typ) && private_room(x, y)) {
        int r = room_index(x, y);

        return (r && !L.room[r]);
    }
    for (i = -1; i <= 1; i++)
        for (j = -1; j <= 1; j++)
            if ((i || j) && unseen(x + i, y + j))
                return TRUE;
    return FALSE;
}

static boolean
been_at(int x, int y)
{
    int l = ledger_no(&u.uz);

    return (l >= 0 && l < SIZE(been) && (been[l][x][y / 8] & (1 << (y % 8))));
}

static void
new_level_memory()
{
    if (L.valid && on_level(&L.lev, &u.uz))
        return;
    (void) memset((genericptr_t) &L, 0, sizeof L);
    L.valid = TRUE;
    assign_level(&L.lev, &u.uz);
    nfoes = 0;
    S.gx = S.sx = 0;
    S.sleft = S.stuck = S.wait = 0;
}

/* ------------------------------------------------------------------------
 * Monsters
 * ------------------------------------------------------------------------ */

static boolean
shown(struct monst *m)
{
    return (!DEADMONSTER(m) && canspotmon(m) && !m->mundetected
            && M_AP_TYPE(m) != M_AP_FURNITURE
            && M_AP_TYPE(m) != M_AP_OBJECT);
}

/* cannot follow: fungi, jellies, floating eyes */
static boolean
is_slow(struct monst *m)
{
    return (m->data->mmove <= 3);
}

/* hurts only who touches it. Not a gas spore: a pet may set it off. */
static boolean
only_passive(struct monst *m)
{
    int i;

    if (m->data == &mons[PM_GAS_SPORE])
        return FALSE;
    for (i = 0; i < NATTK; i++)
        if (m->data->mattk[i].aatyp != AT_NONE
            && m->data->mattk[i].aatyp != AT_BOOM)
            return FALSE;
    return TRUE;
}

static int
foe_index(unsigned id)
{
    int i;

    for (i = 0; i < nfoes; i++)
        if (foes[i].id == id)
            return i;
    return -1;
}

/* a monster in sight the walk must not go on with, or NULL */
static struct monst *
threat()
{
    struct monst *m, *best = 0;
    int i;

    for (m = fmon; m; m = m->nmon) {
        if (!shown(m) || m->mtame || (m->mpeaceful && !Hallucination)
            || is_slow(m) || noattacks(m->data))
            continue;
        if (!couldsee(m->mx, m->my))
            continue;
        i = foe_index(m->m_id);
        /* the player has said to go on: until it is beside the hero. Where
           everybody is hostile (the Mines, for most heroes) stopping for
           every move of every foe would mean no walk at all. */
        if (i >= 0 && foes[i].ok && distmin(u.ux, u.uy, m->mx, m->my) > 1)
            continue;
        if (!best || distu(m->mx, m->my) < distu(best->mx, best->my))
            best = m;
    }
    return best;
}

/* remember who is in sight and where; ok: the player goes on all the same */
static void
note_foes(ok)
boolean ok;
{
    struct monst *m;
    int i;

    for (m = fmon; m; m = m->nmon) {
        if (!shown(m) || m->mtame || (m->mpeaceful && !Hallucination)
            || is_slow(m) || noattacks(m->data) || !couldsee(m->mx, m->my))
            continue;
        i = foe_index(m->m_id);
        if (i < 0) {
            if (nfoes >= MAXFOES)
                nfoes = 0;
            i = nfoes++;
            foes[i].id = m->m_id;
            foes[i].ok = FALSE;
            foes[i].still = TRUE;
        } else if (foes[i].x != m->mx || foes[i].y != m->my)
            foes[i].still = FALSE;
        if (ok)
            foes[i].ok = TRUE;
        foes[i].x = m->mx, foes[i].y = m->my;
    }
}

static void
make_avoid(soft)
boolean soft; /* also keep away from foes that could be walked up to */
{
    struct monst *m;
    int x, y, i, j;

    (void) memset((genericptr_t) avoid, 0, sizeof avoid);
    /* one that stands still is remembered until its square is seen empty:
       forgetting it out of sight makes the walk turn back and forth */
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++)
            if (L.slow[x][y] && cansee(x, y))
                L.slow[x][y] = 0;
    for (m = fmon; m; m = m->nmon) {
        if (!shown(m) || m->mtame)
            continue;
        if (m->mpeaceful) {
            /* go around it; with no other way wait for it longer */
            if (S.wait > (soft ? 4 : 20))
                avoid[m->mx][m->my] = 1;
        } else if (is_slow(m)) {
            L.slow[m->mx][m->my] = only_passive(m) ? SLOW_ON : SLOW_NEAR;
            L.who[m->mx][m->my] = monsndx(m->data) + 1;
        } else if ((i = foe_index(m->m_id)) >= 0 && foes[i].ok) {
            if (foes[i].still && foes[i].x == m->mx && foes[i].y == m->my) {
                L.slow[m->mx][m->my] = SLOW_SOFT;
                L.who[m->mx][m->my] = monsndx(m->data) + 1;
            } else if (soft)
                avoid[m->mx][m->my] = 1;
        }
    }
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (L.slow[x][y] == SLOW_ON
                || (L.slow[x][y] == SLOW_NEAR && L.close && !soft))
                avoid[x][y] = 1;
            else if (L.slow[x][y] == SLOW_NEAR
                     || (L.slow[x][y] == SLOW_SOFT && soft))
                for (i = -1; i <= 1; i++)
                    for (j = -1; j <= 1; j++)
                        if (isok(x + i, y + j))
                            avoid[x + i][y + j] = 1;
        }
}

/* ------------------------------------------------------------------------
 * Paths
 * ------------------------------------------------------------------------ */

/* a diagonal step between two rocks that only the weight of the pack forbids
   (test_move(): more than 600) */
static boolean
narrow(int x, int y, int dx, int dy)
{
    struct trap *t = t_at(x + dx, y + dy);

    return (dx && dy && bad_rock(youmonst.data, x, y + dy)
            && bad_rock(youmonst.data, x + dx, y)
            && cant_squeeze_thru(&youmonst) == 2
            && !is_boulder(x + dx, y + dy) && !(t && t->tseen));
}

static void
measure()
{
    static coord q[COLNO * ROWNO];
    static const int o[] = { 0, 2, 4, 6, 1, 3, 5, 7 };
    int h = 0, t = 0, d, run = context.run;
    int dirmax = NODIAG(u.umonnum) ? 4 : 8;

    (void) memset((genericptr_t) dist, 0, sizeof dist);
    q[t].x = u.ux, q[t++].y = u.uy;
    dist[u.ux][u.uy] = 1;
    context.run = 8; /* test_move(): not over known traps or into water */
    while (h < t) {
        int x = q[h].x, y = q[h++].y;

        for (d = 0; d < dirmax; d++) {
            int dx = xdir[o[d]], dy = ydir[o[d]], nx = x + dx, ny = y + dy;

            if (!isok(nx, ny) || dist[nx][ny] || avoid[nx][ny]
                || !walkable(nx, ny))
                continue;
            if (dx && dy && (closed_dr(x, y) || closed_dr(nx, ny)))
                continue;
            if (is_boulder(nx, ny) && dx && dy)
                continue;
            if (!test_move(x, y, dx, dy, TEST_TRAV)
                && !(lighter && narrow(x, y, dx, dy)))
                continue;
            dist[nx][ny] = dist[x][y] + 1;
            from[nx][ny].x = x, from[nx][ny].y = y;
            q[t].x = nx, q[t++].y = ny;
        }
    }
    context.run = run;
}

/* the nearest square with something new to see */
static boolean
pick_goal()
{
    long best = 0L, c;
    int x, y, bx = 0, by = 0;

    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (dist[x][y] < 2 || !frontier(x, y))
                continue;
            c = (long) dist[x][y] * 8192L + (long) dist2(u.ux, u.uy, x, y);
            if (!bx || c < best)
                best = c, bx = x, by = y;
        }
    S.gx = bx, S.gy = by;
    return (bx != 0);
}

/* keep the goal while it is worth going to, else take another */
static boolean
aim()
{
    int gx = S.gx, gy = S.gy;

    make_avoid(TRUE);
    measure();
    if (gx && dist[gx][gy] > 1 && frontier(gx, gy))
        return TRUE;
    if (pick_goal())
        return TRUE;
    /* only past a foe the player knows of: go up to it */
    make_avoid(FALSE);
    measure();
    if (gx && dist[gx][gy] > 1 && frontier(gx, gy)) {
        S.gx = gx, S.gy = gy;
        return TRUE;
    }
    return pick_goal();
}

/* the first square of the way to <x,y> */
static void
first_step(int x, int y, int *nx, int *ny)
{
    while (from[x][y].x != u.ux || from[x][y].y != u.uy) {
        int a = from[x][y].x, b = from[x][y].y;

        x = a, y = b;
    }
    *nx = x, *ny = y;
}

/* ------------------------------------------------------------------------
 * Stopping
 * ------------------------------------------------------------------------ */

static void
because(const char *why, int x, int y)
{
    Strcpy(S.why, why);
    S.ax = x, S.ay = y;
    S.name[0] = '\0';
    S.again = FALSE;
}

static void
name_mon(struct monst *m)
{
    Strcpy(S.name, distant_monnam(m, ARTICLE_NONE, S.name));
}

static void
name_square(int x, int y)
{
    char monbuf[BUFSZ];

    S.name[0] = monbuf[0] = '\0';
    (void) lookat(x, y, S.name, monbuf);
}

/* the walk cannot start or go on, whatever is on the map */
static boolean
unfit()
{
    int hp = Upolyd ? u.mh : u.uhp, mx = Upolyd ? u.mhmax : u.uhpmax;

    if (u.uswallow)
        because("swallowed", 0, 0);
    else if (u.utrap && !(S.strug && S.mode != WHX_REST)) {
        because("trapped", u.ux, u.uy);
        S.again = TRUE;
    }
    else if (S.mode != WHX_REST && Blind)
        because("blind", 0, 0);
    else if (S.mode != WHX_REST && (Confusion || Stunned))
        because("confused", 0, 0);
    else if (S.mode != WHX_REST && Hallucination)
        because("hallu", 0, 0);
    else if (S.mode != WHX_REST && In_sokoban(&u.uz))
        because("sokoban", 0, 0);
    else if (S.mode != WHX_REST && (Underwater || Is_airlevel(&u.uz)
                                    || Is_waterlevel(&u.uz)))
        because("place", 0, 0);
    else if (S.mode != WHX_REST && near_capacity() > MOD_ENCUMBER)
        because("load", 0, 0);
    else if (u.uhs >= WEAK && !S.okhungry && S.t0 == moves) {
        because("hungry", 0, 0);
        S.again = TRUE;
    } else if (S.mode != WHX_REST && hp * 3 < mx && S.t0 == moves
               && !S.oklowhp) {
        because("lowhp", 0, 0);
        S.again = TRUE;
    } else
        return FALSE;
    return TRUE;
}

/* a monster in sight: because() and TRUE */
static boolean
seen_threat()
{
    struct monst *m = threat();

    if (!m)
        return FALSE;
    because("foe", m->mx, m->my);
    name_mon(m);
    /* beside the hero it has to be dealt with; else asking again goes on */
    S.again = (distmin(u.ux, u.uy, m->mx, m->my) > 1);
    return TRUE;
}

/* ------------------------------------------------------------------------
 * No way on: where to look
 * ------------------------------------------------------------------------ */

static int
blank_beyond(int x, int y, int dx, int dy)
{
    int i, j, a, b, n = 0, cx = x + dx * 6, cy = y + dy * 4;

    for (i = -5; i <= 5; i++)
        for (j = -3; j <= 3; j++) {
            a = cx + i, b = cy + j;
            if (a > 1 && a < COLNO - 1 && b > 0 && b < ROWNO - 1
                && CM(a, b) == S_stone)
                n++;
        }
    return n * 100 / 77;
}

/* where the way breaks off: 3 a doorway with nothing behind it, 2 the end of a
   corridor, 1 a corridor square whose ways on all lie together on one side (an
   end beside a bend looks like this, and so do some bends); else 0 */
static int
dead_end(int x, int y)
{
    int i, a, b, n = 0, turns = 0;
    boolean on[8];
    int c = CM(x, y);

    if (c == S_ndoor || c == S_vodoor || c == S_hodoor) {
        for (i = 0; i < 8; i += 2) {
            a = x + xdir[i], b = y + ydir[i];
            if (isok(a, b) && CM(a, b) == S_stone && !walkable(a, b)
                && !is_boulder(a, b)
                && isok(x - xdir[i], y - ydir[i])
                && walkable(x - xdir[i], y - ydir[i]))
                return 3;
        }
        return 0;
    }
    if (!corridor(x, y) && !(is_thing(x, y) && levl[x][y].typ == CORR))
        return 0;
    for (i = 0; i < 8; i++) { /* xdir, ydir go round the square */
        a = x + xdir[i], b = y + ydir[i];
        on[i] = isok(a, b) && (is_boulder(a, b) || closed_dr(a, b)
                               || walkable(a, b));
        n += on[i];
    }
    if (n <= 1)
        return 2;
    for (i = 0; i < 8; i++)
        turns += (on[i] != on[(i + 1) % 8]);
    return (turns == 2 && n <= 3) ? 1 : 0;
}

/* How likely something hidden is still there after n searches beside it, as a
   share of what it was before: each search finds it one time in seven. After a
   round of 15 a tenth is left, so another place comes first. */
static double
unfound(int n)
{
    double v = 1.0;

    while (n-- > 0)
        v *= 6.0 / 7.0;
    return v;
}

/* the share of a wide stretch of map beyond <x,y>, in that direction, that is
   still blank, 0..1: a room fits there. Only what lies on the map counts, so a
   strip along its edge is worth as much as one in the middle, as long as it is
   wide enough for a room */
static double
blank_land(int x, int y, int dx, int dy)
{
    int i, j, a, b, n = 0, m = 0;

    for (i = -10; i <= 10; i++)
        for (j = -5; j <= 5; j++) {
            a = x + dx * 11 + i, b = y + dy * 6 + j;
            if (a <= 1 || a >= COLNO - 1 || b <= 0 || b >= ROWNO - 1)
                continue;
            m++;
            if (CM(a, b) == S_stone)
                n++;
        }
    return (m < 40) ? 0.0 : (double) n / m;
}

/* how much searching from <x,y> promises, by the map alone */
static double
promise(int x, int y)
{
    double v = 0.0, w, land = 0.0;
    int i, j, a, b, c, n, k;

    if ((k = dead_end(x, y)) != 0) {
        for (n = 0, i = 0; i < 8; i += 2) {
            b = blank_beyond(x, y, xdir[i], ydir[i]);
            if (b > n)
                n = b;
            w = blank_land(x, y, xdir[i], ydir[i]);
            if (w > land)
                land = w;
        }
        return (k == 3 ? 6.0 : k == 2 ? 3.0 : 1.0) * (0.3 + n / 100.0)
               * (0.1 + land * land) * unfound(L.searched[x][y]);
    }
    for (i = -1; i <= 1; i++)
        for (j = -1; j <= 1; j++) {
            a = x + i, b = y + j;
            if (!isok(a, b))
                continue;
            c = CM(a, b);
            if (c == S_vwall && i)
                n = blank_beyond(a, b, i, 0), land = blank_land(a, b, i, 0);
            else if (c == S_hwall && j)
                n = blank_beyond(a, b, 0, j), land = blank_land(a, b, 0, j);
            else
                continue;
            if (n < 30)
                continue;
            v += n / 100.0 / 6.0 * (0.1 + land * land)
                 * unfound(L.searched[a][b]);
        }
    return v;
}

static boolean
best_search(int *bx, int *by)
{
    double v, best = 0.0;
    int x, y;

    *bx = *by = 0;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++)
            if (dist[x][y]
                && (v = promise(x, y) / (dist[x][y] + 30)) > best)
                best = v, *bx = x, *by = y;
    return (*bx != 0);
}

static boolean
can_kick()
{
    return !(nolimbs(youmonst.data) || slithy(youmonst.data)
             || verysmall(youmonst.data) || u.usteed || Wounded_legs
             || Levitation || near_capacity() > SLT_ENCUMBER);
}

/* a locked door worth kicking and the square to kick it from. Not a shop's
   (it is closed for inventory) and not in a town with a watch. */
static boolean
kick_from(int *dx, int *dy, int *kx, int *ky)
{
    int x, y, d, best = 0;

    *dx = 0;
    if (!can_kick())
        return FALSE;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (!L.locked[x][y] || !closed_dr(x, y) || L.kicks[x][y] > 25
                || *in_rooms(x, y, SHOPBASE) || in_town(x, y))
                continue;
            for (d = 0; d < 8; d += 2) {
                int a = x + xdir[d], b = y + ydir[d];

                if (isok(a, b) && dist[a][b]
                    && (!best || dist[a][b] < best)) {
                    best = dist[a][b];
                    *dx = x, *dy = y, *kx = a, *ky = b;
                }
            }
        }
    return (*dx != 0);
}

/* a boulder that has something new behind it */
static boolean
boulder_way(int *bx, int *by)
{
    int x, y, sx = S.gx, sy = S.gy;
    boolean ok;

    *bx = *by = 0;
    pushing = TRUE;
    measure();
    ok = pick_goal();
    if (ok)
        for (x = S.gx, y = S.gy; x != u.ux || y != u.uy;) {
            int a = from[x][y].x, b = from[x][y].y;

            if (is_boulder(x, y))
                *bx = x, *by = y;
            x = a, y = b;
        }
    pushing = FALSE;
    measure();
    S.gx = sx, S.gy = sy;
    return (ok && *bx);
}

/* who bars the way to what is left to explore, or (find) to the best place to
   search: because() and TRUE */
static boolean
blocked_by(boolean find)
{
    char sv[COLNO][ROWNO];
    int x, y, i, j, who = 0;
    struct monst *m = 0;
    boolean ok, barred = FALSE;

    (void) memcpy((genericptr_t) sv, (genericptr_t) avoid, sizeof sv);
    (void) memset((genericptr_t) avoid, 0, sizeof avoid);
    measure();
    ok = find ? best_search(&S.gx, &S.gy) : pick_goal();
    if (ok && find) {
        for (x = S.gx, y = S.gy; x != u.ux || y != u.uy;) {
            int a = from[x][y].x, b = from[x][y].y;

            if (sv[x][y])
                barred = TRUE;
            x = a, y = b;
        }
        ok = barred;
    }
    if (ok) {
        because("blocked", 0, 0);
        for (x = S.gx, y = S.gy; x != u.ux || y != u.uy;) {
            int a = from[x][y].x, b = from[x][y].y;

            if (sv[x][y])
                for (i = -1; i <= 1; i++)
                    for (j = -1; j <= 1; j++)
                        if (isok(x + i, y + j)
                            && (L.slow[x + i][y + j]
                                || (!i && !j && m_at(x, y)))) {
                            S.ax = x + i, S.ay = y + j;
                            m = m_at(x + i, y + j);
                            who = L.slow[x + i][y + j] ? L.who[x + i][y + j]
                                                       : 0;
                        }
            x = a, y = b;
        }
        if (m && shown(m))
            name_mon(m);
        else if (who)
            {
            const char *nm = nhi18n_monname(who - 1);

            Strcpy(S.name, nm ? nm : mons[who - 1].mname);
        }
        /* does asking again help? Somebody peaceful may move on; one that
           stays can be passed beside, unless there is no room */
        if (!who) {
            if (L.wx != S.ax || L.wy != S.ay)
                L.waits = 0, L.wx = S.ax, L.wy = S.ay;
            S.again = (++L.waits < 3); /* a guard may never move */
        }
        else if (!L.close) {
            L.close = TRUE;
            make_avoid(FALSE);
            measure();
            S.again = find ? (dist[S.gx][S.gy] != 0) : pick_goal();
            L.close = FALSE;
        }
    }
    (void) memcpy((genericptr_t) avoid, (genericptr_t) sv, sizeof avoid);
    measure();
    S.gx = 0;
    return ok;
}

/* a way down is at <x,y>, as far as the hero knows: seen there, maybe before
   something came to lie on it, or stood on */
static boolean
way_down(int x, int y)
{
    int c = CM(x, y);
    boolean stairs = (x == xdnstair && y == ydnstair)
                     || (x == xdnladder && y == ydnladder)
                     || (x == sstairs.sx && y == sstairs.sy && !sstairs.up);

    if (x == u.ux && y == u.uy)
        return stairs;
    return (c == S_dnstair || c == S_dnladder
            || (is_thing(x, y) && (L.down[x][y] || (stairs && been_at(x, y)))));
}

/* is there more to see, or a way down, behind a gap the hero is too loaded
   for? because() and the gap */
static boolean
too_loaded()
{
    int x, y, gx = 0, gy = 0;

    lighter = TRUE;
    measure();
    if (pick_goal())
        gx = S.gx, gy = S.gy;
    else
        for (x = 1; x < COLNO && !gx; x++)
            for (y = 0; y < ROWNO; y++)
                if (dist[x][y] > 1
                    && way_down(x, y)) {
                    gx = x, gy = y;
                    break;
                }
    if (gx) {
        for (x = gx, y = gy; x != u.ux || y != u.uy;) {
            int a = from[x][y].x, b = from[x][y].y;

            if (narrow(a, b, x - a, y - b))
                gx = x, gy = y;
            x = a, y = b;
        }
    }
    lighter = FALSE;
    measure();
    S.gx = 0;
    /* reached without a gap after all: nothing to say */
    if (!gx || dist[gx][gy])
        return FALSE;
    S.name[0] = '\0';
    because("tight", gx, gy);
    return TRUE;
}

/* ------------------------------------------------------------------------
 * The step
 * ------------------------------------------------------------------------ */

static void
walk_to(int x, int y)
{
    struct monst *m = m_at(x, y);
    boolean door = closed_door(x, y), rock = is_boulder(x, y);
    boolean oldpick = context.nopick;

    if (m && m->mpeaceful && !m->mtame && canspotmon(m)) {
        /* give it a few turns to get out of the way, then go around */
        if (++S.wait > 4)
            S.gx = 0;
        context.move = 1;
        S.tx = u.ux, S.ty = u.uy;
        return;
    }
    if (S.wait)
        S.wait--;
    u.dx = x - u.ux, u.dy = y - u.uy, u.dz = 0;
    u.tx = S.gx, u.ty = S.gy; /* pickup(): passing over things is silent */
    /* as travel does, except where travel would not open or push */
    context.run = (door || rock) ? 0 : 8;
    /* domove() with nopick does not change places with a pet */
    context.nopick = !flags.pickup && !m;
    context.mv = FALSE;
    context.move = 1;
    u.umoved = FALSE;
    domove();
    context.nopick = oldpick;
    context.run = 0;
    context.mv = context.travel = context.travel1 = FALSE;
    if (door && closed_door(x, y)) {
        /* "This door is locked": the hero knows now */
        if (levl[x][y].doormask & D_LOCKED)
            L.locked[x][y] = 1, S.gx = 0;
        else if (++S.stuck > 30)
            L.given[S.gx][S.gy] = 1, S.gx = 0, S.stuck = 0;
    } else if (!door && u.ux == S.fx && u.uy == S.fy
               && on_level(&S.lev, &u.uz)) {
        if (m && (m = m_at(x, y)) != 0 && m->mtame) {
            /* a pet that does not change places (trapped, say): wait, and
               in the end say so rather than give the way up */
            if (++S.stuck > 20) {
                S.stuck = 0;
                because("blocked", x, y);
                name_mon(m);
                S.again = TRUE;
            }
        } else if (!u.utrap && ++S.stuck > 5) {
            if (S.gx)
                L.given[S.gx][S.gy] = 1;
            S.gx = S.sx = 0, S.stuck = 0;
        }
    } else
        S.stuck = 0;
}

static void
search_here()
{
    int i, j;

    for (i = -1; i <= 1; i++)
        for (j = -1; j <= 1; j++)
            if (isok(u.ux + i, u.uy + j)
                && L.searched[u.ux + i][u.uy + j] < 250)
                L.searched[u.ux + i][u.uy + j]++;
    context.move = 1;
    (void) dosearch();
}

/* no way down is known: it may be under something. The nearest thing on the
   floor of a room that the hero has not stood on */
static boolean
under_what(int *bx, int *by)
{
    int x, y, best = 0;

    *bx = *by = 0;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (way_down(x, y))
                return FALSE;
            if (dist[x][y] && is_thing(x, y) && !been_at(x, y)
                && (x != u.ux || y != u.uy) && levl[x][y].typ != CORR
                && !inside_shop(x, y) && (!best || dist[x][y] < best))
                best = dist[x][y], *bx = x, *by = y;
        }
    if (Is_botlevel(&u.uz))
        *bx = 0; /* nothing to look for */
    return (*bx != 0);
}

/* a step of "find": what may lie on the stairs, then boulders, then locked
   doors, then searching */
static boolean
find_step()
{
    int x, y, dx, dy, kx, ky;

    if (S.sleft <= 0) {
        if (under_what(&dx, &dy)) {
            first_step(dx, dy, &x, &y);
            S.tx = x, S.ty = y;
            walk_to(x, y);
            return TRUE;
        }
        if (boulder_way(&x, &y)) {
            pushing = TRUE;
            measure();
            (void) pick_goal();
            first_step(S.gx, S.gy, &x, &y);
            S.tx = x, S.ty = y;
            walk_to(x, y);
            pushing = FALSE;
            return TRUE;
        }
        if (kick_from(&dx, &dy, &kx, &ky)) {
            if (kx != u.ux || ky != u.uy) {
                first_step(kx, ky, &x, &y);
                S.tx = x, S.ty = y;
                walk_to(x, y);
            } else {
                char q[2];

                L.kicks[dx][dy]++;
                q[0] = Cmd.dirchars[xytod(dx - u.ux, dy - u.uy)];
                q[1] = '\0';
                wh_queue_keys(q);
                context.move = 1;
                (void) dokick();
                wh_queue_keys("");
            }
            return TRUE;
        }
        if (!S.sx || !dist[S.sx][S.sy])
            if (!best_search(&S.sx, &S.sy)) {
                because("nothing", 0, 0);
                return FALSE;
            } else if (L.searched[S.sx][S.sy] >= 2 * SEARCH_TURNS
                       && !L.shutin) {
                /* going round the same places: is it because somebody stands
                   in the way to the others? Said once */
                int sx = S.sx, sy = S.sy;

                if (blocked_by(TRUE)) {
                    L.shutin = TRUE;
                    S.sx = 0;
                    return FALSE;
                }
                S.sx = sx, S.sy = sy;
            }
        if (S.sx != u.ux || S.sy != u.uy) {
            first_step(S.sx, S.sy, &x, &y);
            S.tx = x, S.ty = y;
            walk_to(x, y);
            return TRUE;
        }
        S.sleft = SEARCH_TURNS;
    }
    search_here();
    if (--S.sleft <= 0) {
        S.sx = 0;
        because("searched", 0, 0);
    }
    return TRUE;
}

int
wh_explore_step(mode, fresh, items)
int mode, fresh, items;
{
    int x, y;

    new_level_memory();
    S.active = TRUE;
    S.mode = mode;
    S.items = items ? TRUE : FALSE;
    S.why[0] = '\0';
    S.name[0] = '\0';
    S.again = FALSE;
    S.fx = S.tx = u.ux, S.fy = S.ty = u.uy;
    S.hp = Upolyd ? u.mh : u.uhp;
    S.hs = u.uhs;
    assign_level(&S.lev, &u.uz);
    if (fresh) {
        if (S.lastmoves != moves || S.turns > 0)
            S.okhungry = S.oklowhp = FALSE;
        if (S.lastmoves == moves && !strcmp(S.lastwhy, "hungry"))
            S.okhungry = TRUE;
        if (S.lastmoves == moves && !strcmp(S.lastwhy, "lowhp"))
            S.oklowhp = TRUE;
        S.t0 = moves;
        S.wait = S.stuck = 0;
        S.strug = (u.utrap != 0);
        S.gx = S.sx = S.sleft = 0;
        /* the player asks with these foes in sight: that is a yes */
        note_foes(TRUE);
    }
    if (fresh && !strcmp(S.lastwhy, "blocked"))
        L.close = TRUE;
    pushing = FALSE;
    if (unfit() || seen_threat())
        return 0;
    S.lastwhy[0] = '\0';

    if (mode == WHX_REST) {
        if ((Upolyd ? u.mh >= u.mhmax : u.uhp >= u.uhpmax)
            && !Blind && !Confusion && !Stunned && !Hallucination) {
            because("healed", 0, 0);
            return 0;
        }
        search_here();
        return context.move ? 1 : 0;
    }
    if (aim()) {
        first_step(S.gx, S.gy, &x, &y);
        S.tx = x, S.ty = y;
        {
            struct trap *t = t_at(x, y);

            S.trapseen = (t && t->tseen);
        }
        walk_to(x, y);
        return context.move ? 1 : 0;
    }
    if (mode == WHX_FIND && find_step())
        return context.move ? 1 : 0;
    return 0; /* wh_explore_json() says why */
}

/* ------------------------------------------------------------------------
 * The answer
 * ------------------------------------------------------------------------ */

/* what has come into view; TRUE when a new object or feature did */
static boolean
note_things(struct xb *b, boolean *thing, int *ox, int *oy)
{
    struct monst *m;
    int x, y, n = 0;
    char t[64];

    *thing = FALSE;
    for (m = fmon; m; m = m->nmon)
        if (shown(m) && !m->mtame && !m->mpeaceful && is_slow(m)
            && couldsee(m->mx, m->my) && foe_index(m->m_id) < 0) {
            if (nfoes >= MAXFOES)
                nfoes = 0;
            foes[nfoes].id = m->m_id, foes[nfoes].ok = FALSE;
            foes[nfoes].still = TRUE;
            foes[nfoes].x = m->mx, foes[nfoes].y = m->my;
            nfoes++;
            if (b) {
                char nm[BUFSZ];

                Sprintf(t, "%s{\"k\":\"slow\",\"x\":%d,\"y\":%d,\"n\":",
                        n++ ? "," : "", m->mx, m->my);
                xb_put(b, t);
                xb_str(b, distant_monnam(m, ARTICLE_NONE, nm));
                xb_put(b, "}");
            }
        }
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (CM(x, y) == S_dnstair || CM(x, y) == S_dnladder)
                L.down[x][y] = 1;
            if (!is_thing(x, y) && !is_feature(x, y)) {
                L.noted[x][y] = 0;
                continue;
            }
            if (L.noted[x][y])
                continue;
            L.noted[x][y] = 1;
            if (x == u.ux && y == u.uy)
                continue;
            if (is_thing(x, y) && inside_shop(x, y))
                continue;
            *thing = TRUE, *ox = x, *oy = y;
        }
    return *thing;
}

struct sugg {
    int x, y, d;
};

static void
put_place(struct xb *b, int *n, const char *k, int x, int y, int turns)
{
    char t[96];

    Sprintf(t, "%s{\"k\":\"%s\",\"x\":%d,\"y\":%d,\"turns\":%d}",
            (*n)++ ? "," : "", k, x, y, turns);
    xb_put(b, t);
}

/* "next": what could be done now, by what the hero knows */
static void
put_next(struct xb *b)
{
    int x, y, n = 0, dx, dy, kx, ky;
    boolean down = FALSE;

    xb_put(b, ",\"next\":[");
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (way_down(x, y)) {
                put_place(b, &n, "down", x, y,
                          dist[x][y] ? dist[x][y] - 1 : 0);
                down = TRUE;
            }
        }
    if (under_what(&x, &y))
        put_place(b, &n, "thing", x, y, dist[x][y] - 1);
    if (boulder_way(&x, &y))
        {
        int i, j, near = 0;

        for (i = -1; i <= 1; i++)
            for (j = -1; j <= 1; j++)
                if (isok(x + i, y + j) && dist[x + i][y + j]
                    && (!near || dist[x + i][y + j] < near))
                    near = dist[x + i][y + j];
        put_place(b, &n, "boulder", x, y, near);
    }
    if (kick_from(&dx, &dy, &kx, &ky))
        put_place(b, &n, "door", dx, dy, dist[kx][ky] - 1 + 8);
    if (best_search(&x, &y))
        put_place(b, &n, "search", x, y, dist[x][y] - 1 + SEARCH_TURNS);
    xb_put(b, "],\"down\":");
    xb_put(b, down ? "true" : "false");
}

/* "left": things seen and not walked to, the nearest first, at most 12 */
static void
put_left(struct xb *b)
{
    struct sugg s[12], c;
    int x, y, i, n = 0, total = 0;
    char t[64], nm[BUFSZ], mb[BUFSZ];

    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (!is_thing(x, y) && !is_feature(x, y))
                continue;
            if (been_at(x, y) || (x == u.ux && y == u.uy)
                || (is_thing(x, y) && inside_shop(x, y)))
                continue;
            total++;
            c.x = x, c.y = y;
            c.d = dist[x][y] ? dist[x][y] : 9999;
            for (i = n; i > 0 && s[i - 1].d > c.d; i--)
                if (i < SIZE(s))
                    s[i] = s[i - 1];
            if (i < SIZE(s)) {
                s[i] = c;
                if (n < SIZE(s))
                    n++;
            }
        }
    Sprintf(t, ",\"leftn\":%d,\"left\":[", total);
    xb_put(b, t);
    for (i = 0; i < n; i++) {
        Sprintf(t, "%s{\"x\":%d,\"y\":%d,\"g\":%d,\"d\":%d,\"n\":",
                i ? "," : "", s[i].x, s[i].y,
                levl[s[i].x][s[i].y].glyph, s[i].d == 9999 ? -1 : s[i].d - 1);
        xb_put(b, t);
        nm[0] = mb[0] = '\0';
        (void) lookat(s[i].x, s[i].y, nm, mb);
        xb_str(b, nm);
        xb_put(b, "}");
    }
    xb_put(b, "]");
}

/* because() what happened during the last step, or not */
static void
judge()
{
    int hp = Upolyd ? u.mh : u.uhp, x, y, r;
    struct trap *t;

    if (!on_level(&S.lev, &u.uz)) {
        because("level", 0, 0);
        return;
    }
    if (hp < S.hp) {
        because("hurt", 0, 0);
        return;
    }
    if (seen_threat())
        return;
    if (S.why[0]) /* "searched" */
        return;
    if (S.tx != S.fx || S.ty != S.fy) {
        t = t_at(u.ux, u.uy);
        if ((u.utrap && !S.strug) || (t && t->tseen && u.ux == S.tx && u.uy == S.ty
                        && !S.trapseen)) {
            because("trap", u.ux, u.uy);
            name_square(u.ux, u.uy);
            if (t)
                Strcpy(S.name, defsyms[trap_to_defsym(t->ttyp)].explanation
                                   ? _(defsyms[trap_to_defsym(t->ttyp)]
                                           .explanation)
                                   : "");
            return;
        }
        if ((u.ux != S.tx || u.uy != S.ty)
            && (u.ux != S.fx || u.uy != S.fy)) {
            because("moved", 0, 0);
            return;
        }
    }
    if (u.uhs > S.hs && u.uhs >= HUNGRY) {
        because("hungry", 0, 0);
        S.again = TRUE;
        return;
    }
    if (unfit())
        return;
    /* at the door of a shop or temple */
    x = u.ux, y = u.uy;
    if (S.mode != WHX_REST && IS_DOOR(levl[x][y].typ)
        && (r = room_index(x, y)) != 0 && !L.room[r]) {
        L.room[r] = 1;
        because(rooms[r - ROOMOFFSET].rtype == TEMPLE ? "temple" : "shop",
                x, y);
        return;
    }
}

char *
wh_explore_json()
{
    struct xb b, note;
    int l = ledger_no(&u.uz), ox = 0, oy = 0, x, y;
    boolean thing, on = FALSE;
    static const char *const names[] = { "walk", "find", "rest" };
    char t[96];

    new_level_memory();
    if (l >= 0 && l < SIZE(been))
        been[l][u.ux][u.uy / 8] |= 1 << (u.uy % 8);
    if (!S.active)
        return (char *) 0;
    S.active = FALSE;

    (void) memset((genericptr_t) &b, 0, sizeof b);
    (void) memset((genericptr_t) &note, 0, sizeof note);
    pushing = FALSE;
    if (!S.why[0] || !strcmp(S.why, "searched"))
        judge();
    (void) note_things(&note, &thing, &ox, &oy);
    if (!S.why[0] && S.items && thing && S.mode != WHX_REST) {
        because("item", ox, oy);
        name_square(ox, oy);
    }
    /* the plan; also what "next" and "left" are measured by */
    make_avoid(FALSE);
    measure();
    if (S.mode == WHX_REST) {
        if (!S.why[0]) {
            if ((Upolyd ? u.mh >= u.mhmax : u.uhp >= u.uhpmax)
                && !Blind && !Confusion && !Stunned && !Hallucination)
                because("healed", 0, 0);
            else
                on = TRUE;
        }
    } else if (!S.why[0] || !strcmp(S.why, "searched")) {
        if (aim()) {
            /* a search that opened a way: walk on */
            S.why[0] = '\0';
            S.mode = WHX_WALK;
            S.sleft = S.sx = 0;
            on = TRUE;
        } else if (S.why[0]) {
            ;
        } else if (S.mode == WHX_FIND) {
            if (way_down(u.ux, u.uy) && !L.down[u.ux][u.uy]) {
                L.down[u.ux][u.uy] = 1; /* it was under something */
                because("done", 0, 0);
            } else
                on = TRUE;
        } else {
            boolean bar = blocked_by(FALSE);

            if ((!bar || !S.again) && too_loaded())
                S.again = FALSE;
            else if (!bar)
                because("done", 0, 0);
        }
    }
    if (!on) {
        /* asking again means "yes, I know" for a while */
        Strcpy(S.lastwhy, S.again ? S.why : "");
        S.lastmoves = moves;
        note_foes(FALSE);
    }
    S.turns = moves - S.t0;

    xb_put(&b, on ? "{\"on\":true" : "{\"on\":false");
    Sprintf(t, ",\"mode\":\"%s\",\"turns\":%ld", names[S.mode], S.turns);
    xb_put(&b, t);
    if (note.n) {
        xb_put(&b, ",\"note\":[");
        xb_put(&b, note.p);
        xb_put(&b, "]");
    }
    if (on) {
        if (S.mode != WHX_REST && S.gx && dist[S.gx][S.gy]) {
            int n = 0;
            static coord w[COLNO * ROWNO];

            for (x = S.gx, y = S.gy; x != u.ux || y != u.uy;) {
                int a = from[x][y].x, c = from[x][y].y;

                w[n].x = x, w[n++].y = y;
                x = a, y = c;
            }
            xb_xy(&b, ",\"goal\":", S.gx, S.gy);
            xb_put(&b, ",\"path\":[");
            while (--n >= 0) {
                xb_xy(&b, "", w[n].x, w[n].y);
                xb_put(&b, n ? "," : "");
            }
            xb_put(&b, "]");
        }
    } else {
        xb_put(&b, ",\"why\":");
        xb_str(&b, S.why);
        if (S.ax)
            xb_xy(&b, ",\"at\":", S.ax, S.ay);
        if (S.name[0]) {
            xb_put(&b, ",\"n\":");
            xb_str(&b, S.name);
        }
        if (S.again)
            xb_put(&b, ",\"again\":true");
        if (!strcmp(S.why, "tight")) {
            /* how much has to go: cant_squeeze_thru() */
            Sprintf(t, ",\"over\":%d", inv_weight() + weight_cap() - 600);
            xb_put(&b, t);
        }
        if (!strcmp(S.why, "done") || !strcmp(S.why, "searched")
            || !strcmp(S.why, "nothing") || !strcmp(S.why, "blocked")
            || !strcmp(S.why, "tight")) {
            put_next(&b);
            put_left(&b);
        }
    }
    xb_put(&b, "}");
    if (note.p)
        free((genericptr_t) note.p);
    return b.p;
}

/* ------------------------------------------------------------------------
 * Level generation: the stairs can be reached without searching
 * ------------------------------------------------------------------------ */

/* hidden or barred squares count far more than steps, so the way that needs
   the fewest of them opened is taken, and only that way is opened */
static void
open_way(int ux0, int uy0, int gox, int goy)
{
    static long c[COLNO][ROWNO];
    static coord f[COLNO][ROWNO];
    int x, y, d;
    boolean ch = TRUE;
    const long FAR = 1L << 28;
    struct obj *o;

    if (!ux0 || !gox || (gox == ux0 && goy == uy0))
        return;
    for (x = 0; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++)
            c[x][y] = FAR;
    c[ux0][uy0] = 0L;
    while (ch) {
        ch = FALSE;
        for (x = 1; x < COLNO; x++)
            for (y = 0; y < ROWNO; y++) {
                int s = levl[x][y].typ;

                if (c[x][y] >= FAR)
                    continue;
                for (d = 0; d < 8; d++) {
                    int nx = x + xdir[d], ny = y + ydir[d], t;
                    long w;

                    if (!isok(nx, ny))
                        continue;
                    t = levl[nx][ny].typ;
                    if (t != SDOOR && t != SCORR && !SPACE_POS(t)
                        && t != DOOR)
                        continue;
                    if (xdir[d] && ydir[d]
                        && (t == DOOR || t == SDOOR || s == DOOR
                            || s == SDOOR))
                        continue;
                    w = c[x][y] + 1L;
                    if (t == SDOOR || t == SCORR)
                        w += 1000L;
                    if (t == DOOR && (levl[nx][ny].doormask & D_LOCKED))
                        w += 1000L;
                    if (sobj_at(BOULDER, nx, ny))
                        w += 300L;
                    if (w < c[nx][ny]) {
                        c[nx][ny] = w;
                        f[nx][ny].x = x, f[nx][ny].y = y;
                        ch = TRUE;
                    }
                }
            }
    }
    if (c[gox][goy] >= FAR)
        return;
    for (x = gox, y = goy; x != ux0 || y != uy0;) {
        int a = f[x][y].x, b = f[x][y].y;

        if (levl[x][y].typ == SDOOR)
            cvt_sdoor_to_door(&levl[x][y]);
        else if (levl[x][y].typ == SCORR)
            levl[x][y].typ = CORR;
        if (levl[x][y].typ == DOOR && (levl[x][y].doormask & D_LOCKED))
            levl[x][y].doormask =
                (levl[x][y].doormask & D_TRAPPED) | D_CLOSED;
        if (levl[x][y].typ == CORR || levl[x][y].typ == DOOR)
            while ((o = sobj_at(BOULDER, x, y)) != 0)
                delobj(o);
        x = a, y = b;
    }
}

/* objects made on top of the stairs hide them on the map: move them to the
   floor beside */
static void
clear_stairs(int x, int y)
{
    struct obj *o, *next;
    int d, nx, ny;

    if (!x)
        return;
    for (o = level.objects[x][y]; o; o = next) {
        next = o->nexthere;
        for (d = 0; d < 8; d++) {
            nx = x + xdir[d], ny = y + ydir[d];
            if (isok(nx, ny) && levl[nx][ny].typ == ROOM && !t_at(nx, ny)
                && !sobj_at(BOULDER, nx, ny)) {
                obj_extract_self(o);
                place_object(o, nx, ny);
                break;
            }
        }
    }
}

void
wh_open_way_to_stairs()
{
    int x = (int) xupstair, y = (int) yupstair;

    /* only levels of rooms and corridors made at random */
    if (wh_vanilla_maps || level.flags.is_maze_lev || !nroom
        || Is_special(&u.uz) || dungeons[u.uz.dnum].proto[0]
        || In_quest(&u.uz) || Inhell || Is_rogue_level(&u.uz))
        return;
    /* level 1 has no ordinary stairs up: the way out is the special stairs */
    if (!x && sstairs.up)
        x = (int) sstairs.sx, y = (int) sstairs.sy;
    open_way(x, y, (int) xdnstair, (int) ydnstair);
    open_way(x, y, (int) sstairs.sx, (int) sstairs.sy);
    clear_stairs((int) xdnstair, (int) ydnstair);
    clear_stairs((int) sstairs.sx, (int) sstairs.sy);
}
