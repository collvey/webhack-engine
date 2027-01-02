/* WebHack player interaction: engine-side resolution and execution.
 * collvey/WebHack-Steam#35; design: "玩家互动优化" and its four sub-pages.
 * See include/whinteract.h for the overall flow.
 *
 * Only reads what the hero knows: monsters through canspotmon() with
 * disguised and hidden ones left out, traps only when tseen, doors and the
 * "remembered, unseen monster" marker through the displayed glyph (never
 * the real doormask), objects underfoot only when look_here() would list
 * them. Nothing here changes game state.
 */

#include "hack.h"
#include "whnote.h"
#include "func_tab.h"
#include "whinteract.h"
#include "whdebug.h"
#include "whexplore.h"
#include "whpet.h"
#include <stdarg.h>

/* ------------------------------------------------------------------------
 * JSON buffer
 * ------------------------------------------------------------------------ */

struct jb {
    char *p;
    size_t n, cap;
};

static void
jb_grow(struct jb *b, size_t more)
{
    if (b->n + more + 1 <= b->cap)
        return;
    while (b->n + more + 1 > b->cap)
        b->cap = b->cap ? b->cap * 2 : 4096;
    b->p = (char *) realloc(b->p, b->cap);
}

static void
jb_put(struct jb *b, const char *s)
{
    size_t l = strlen(s);

    jb_grow(b, l);
    memcpy(b->p + b->n, s, l);
    b->n += l;
    b->p[b->n] = '\0';
}

static void
jb_printf(struct jb *b, const char *fmt, ...)
{
    char tmp[512];
    va_list ap;

    va_start(ap, fmt);
    (void) vsnprintf(tmp, sizeof tmp, fmt, ap);
    va_end(ap);
    jb_put(b, tmp);
}

static void
jb_str(struct jb *b, const char *s)
{
    char tmp[8];

    jb_put(b, "\"");
    for (; s && *s; s++) {
        unsigned char c = (unsigned char) *s;

        if (c == '"' || c == '\\') {
            tmp[0] = '\\', tmp[1] = (char) c, tmp[2] = '\0';
            jb_put(b, tmp);
        } else if (c < 0x20) {
            Sprintf(tmp, "\\u%04x", c);
            jb_put(b, tmp);
        } else {
            tmp[0] = (char) c, tmp[1] = '\0';
            jb_put(b, tmp);
        }
    }
    jb_put(b, "\"");
}

/* list of action names: ["a","b"] */
struct acts {
    const char *v[24];
    int n;
};

static void
act_add(struct acts *a, const char *name)
{
    if (a->n < (int) SIZE(a->v))
        a->v[a->n++] = name;
}

static void
jb_acts(struct jb *b, const struct acts *a)
{
    int i;

    jb_put(b, "\"acts\":[");
    for (i = 0; i < a->n; i++) {
        if (i)
            jb_put(b, ",");
        jb_str(b, a->v[i]);
    }
    jb_put(b, "]");
}

/* ------------------------------------------------------------------------
 * What the hero knows
 * ------------------------------------------------------------------------ */

static schar last_dx = 0, last_dy = -1; /* "facing": last nonzero u.dx/u.dy */

static void
update_facing()
{
    if (u.dx || u.dy) {
        last_dx = u.dx;
        last_dy = u.dy;
    }
}

static boolean
carrying_pick()
{
    return (carrying(PICK_AXE) || carrying(DWARVISH_MATTOCK)) ? TRUE : FALSE;
}

static boolean
carrying_unlocker()
{
    return (carrying(SKELETON_KEY) || carrying(LOCK_PICK)
            || carrying(CREDIT_CARD)) ? TRUE : FALSE;
}

static boolean
carrying_class(oclass)
int oclass;
{
    struct obj *o;

    for (o = invent; o; o = o->nobj)
        if (o->oclass == oclass)
            return TRUE;
    return FALSE;
}

static boolean
at_upstairs(x, y)
int x, y;
{
    return ((x == xupstair && y == yupstair)
            || (x == sstairs.sx && y == sstairs.sy && sstairs.up)
            || (x == xupladder && y == yupladder)) ? TRUE : FALSE;
}

static boolean
at_dnstairs(x, y)
int x, y;
{
    return ((x == xdnstair && y == ydnstair)
            || (x == sstairs.sx && y == sstairs.sy && !sstairs.up)
            || (x == xdnladder && y == ydnladder)) ? TRUE : FALSE;
}

/* look_here() lists no objects under water (unless underwater) or lava.
   A blind hero feels what lies here on stepping on it (pickup.c check_here(),
   display.c feel_location()), so it is known as long as the floor is within
   reach; doname() names what was never seen no closer than "potion" */
static boolean
floor_objects_known()
{
    if (u.uswallow || (Blind && !can_reach_floor(TRUE)))
        return FALSE;
    if (is_lava(u.ux, u.uy))
        return FALSE;
    if (is_pool(u.ux, u.uy) && !Underwater)
        return FALSE;
    return TRUE;
}

/* the terrain underfoot: a stable key the client maps to its slot */
static const char *
terrain_key(x, y)
int x, y;
{
    int typ = levl[x][y].typ;

    if (at_upstairs(x, y))
        return (x == xupladder && y == yupladder) ? "ladder_up" : "stairs_up";
    if (at_dnstairs(x, y))
        return (x == xdnladder && y == ydnladder) ? "ladder_down"
                                                 : "stairs_down";
    if (IS_FOUNTAIN(typ))
        return "fountain";
    if (IS_SINK(typ))
        return "sink";
    if (IS_THRONE(typ))
        return "throne";
    if (IS_ALTAR(typ))
        return "altar";
    if (IS_GRAVE(typ))
        return "grave";
    if (is_lava(x, y))
        return "lava";
    if (is_pool(x, y))
        return "water";
    if (Is_airlevel(&u.uz))
        return "air";
    if (Is_waterlevel(&u.uz))
        return "water";
    if (is_ice(x, y))
        return "ice";
    if (IS_DOOR(typ))
        return "doorway";
    if (typ == DRAWBRIDGE_DOWN)
        return "drawbridge";
    if (typ == CORR)
        return "corridor";
    return "floor";
}

static boolean
engravable_terrain(key)
const char *key;
{
    return (!strcmp(key, "lava") || !strcmp(key, "water")
            || !strcmp(key, "air")) ? FALSE : TRUE;
}

/* Adjacent square kinds */
enum adjkind {
    AK_NONE = 0, AK_HOSTILE, AK_PEACEFUL, AK_PET, AK_PASSIVE, AK_MONSTER,
    AK_INVIS, AK_DOOR_CLOSED, AK_DOOR_OPEN, AK_BOULDER, AK_TRAP, AK_WALL,
    AK_FLOOR
};

static const char *const adjkind_names[] = {
    "none", "hostile", "peaceful", "pet", "passive", "monster", "invis",
    "door_closed", "door_open", "boulder", "trap", "wall", "floor"
};

/* a monster the hero can see as a monster: not disguised, not hidden */
static struct monst *
seen_monster(x, y)
int x, y;
{
    struct monst *m = m_at(x, y);

    if (!m || !canspotmon(m) || m->mundetected)
        return (struct monst *) 0;
    if (M_AP_TYPE(m) == M_AP_FURNITURE || M_AP_TYPE(m) == M_AP_OBJECT)
        return (struct monst *) 0;
    return m;
}

/* hack.c monster_nearby(): the conditions that interrupt resting */
static boolean
threatening(m)
struct monst *m;
{
    return (!m->mpeaceful && !noattacks(m->data) && m->mcanmove
            && !m->msleeping && (!m->minvis || See_invisible)
            && !onscary(u.ux, u.uy, m)) ? TRUE : FALSE;
}

static enum adjkind
adj_kind(x, y, mp)
int x, y;
struct monst **mp;
{
    struct monst *m = seen_monster(x, y);
    int glyph = glyph_at(x, y);

    *mp = m;
    if (m) {
        if (Hallucination)
            return AK_MONSTER;
        if (m->mtame)
            return AK_PET;
        if (m->mpeaceful)
            return AK_PEACEFUL;
        if (noattacks(m->data))
            return AK_PASSIVE;
        return AK_HOSTILE;
    }
    if (glyph_is_invisible(glyph))
        return AK_INVIS;
    /* Traps first: a trap's glyph is in the cmap range as well
       (glyph_is_cmap() is true for it), so the test below would call a
       displayed trap plain floor and its menu would never offer #untrap. */
    if (glyph_is_trap(glyph))
        return AK_TRAP;
    if (glyph_is_cmap(glyph)) {
        int cm = glyph_to_cmap(glyph);

        if (cm == S_vcdoor || cm == S_hcdoor)
            return AK_DOOR_CLOSED;
        if (cm == S_vodoor || cm == S_hodoor)
            return AK_DOOR_OPEN;
        if (cm >= S_stone && cm <= S_trwall)
            return AK_WALL;
        if (cm == S_tree || cm == S_bars)
            return AK_WALL;
        return AK_FLOOR;
    }
    if (glyph_is_object(glyph) && glyph_to_obj(glyph) == BOULDER)
        return AK_BOULDER;
    return AK_FLOOR;
}

/* ------------------------------------------------------------------------
 * Default target and action (sub-page 默认目标和默认动作)
 * ------------------------------------------------------------------------ */

struct wh_default {
    int lv;          /* 1..11 */
    const char *at;  /* "engulf", "adj", "here", or null */
    int dx, dy;
    const char *slot; /* for "here": "terrain", "container", "items" */
    const char *act;
};

/* direction indexes (xdir/ydir run clockwise from west), nearest the
   facing direction first; on a tie the hero's right hand side first */
static void
dir_order(order)
int order[8];
{
    int f = xytod(last_dx, last_dy), i, k = 0;

    if (f < 0)
        f = 2; /* north */
    order[k++] = f;
    for (i = 1; i <= 3; i++) {
        order[k++] = (f + i) % 8; /* clockwise = right hand */
        order[k++] = (f - i + 8) % 8;
    }
    order[k++] = (f + 4) % 8;
}

static boolean
diag_ok(d)
int d;
{
    return (!NODIAG(u.umonnum) || (xdir[d] == 0 || ydir[d] == 0)) ? TRUE
                                                                 : FALSE;
}

/* WebHack-Steam#47: a peaceful shopkeeper of the shop the hero is in, to
   whom something is owed (the bill or a debit): talking to it is paying. */
static boolean
owed_shk(m)
struct monst *m;
{
    return (boolean) (m && m->isshk && m->mpeaceful && *u.ushops
                      && shop_keeper(*u.ushops) == m && inhishop(m)
                      && (ESHK(m)->billct || ESHK(m)->debit));
}

static void
compute_default(def)
struct wh_default *def;
{
    int order[8], i, d, x, y, found, fd = -1;
    struct monst *m;
    struct obj *o;
    boolean reach = can_reach_floor(TRUE);
    boolean impaired = (Confusion || Stunned || Hallucination) ? TRUE : FALSE;
    boolean objs = floor_objects_known();
    enum adjkind k;

    memset(def, 0, sizeof *def);
    dir_order(order);

    /* 1: engulfed */
    if (u.uswallow && u.ustuck) {
        def->lv = 1, def->at = "engulf", def->act = "attack";
        return;
    }
    /* 2: held */
    if (u.ustuck && !u.uswallow) {
        def->lv = 2, def->at = "adj", def->act = "attack";
        def->dx = u.ustuck->mx - u.ux, def->dy = u.ustuck->my - u.uy;
        return;
    }
    if (!impaired) {
        /* 3: threatening hostile; 4: hostile that can't act;
           5: remembered unseen monster */
        int lv;

        for (lv = 3; lv <= 5; lv++)
            for (i = 0; i < 8; i++) {
                d = order[i];
                if (!diag_ok(d))
                    continue;
                x = u.ux + xdir[d], y = u.uy + ydir[d];
                if (!isok(x, y))
                    continue;
                k = adj_kind(x, y, &m);
                if ((lv == 3 && k == AK_HOSTILE && threatening(m))
                    || (lv == 4 && k == AK_HOSTILE && !threatening(m))
                    || (lv == 5 && k == AK_INVIS)) {
                    def->lv = lv, def->at = "adj", def->act = "attack";
                    def->dx = xdir[d], def->dy = ydir[d];
                    return;
                }
            }
    }
    if (!impaired) {
        /* 9: the square in front is a closed door or a peaceful;
           10: exactly one such among the other seven.
           A target on the map comes before one underfoot: Space acts
           on the map first and Tab moves on to the floor panel
           (WebHack-Steam#35, round 3 item 4). */
        found = 0;
        for (i = 0; i < 8; i++) {
            d = order[i];
            if (!diag_ok(d))
                continue;
            x = u.ux + xdir[d], y = u.uy + ydir[d];
            if (!isok(x, y))
                continue;
            k = adj_kind(x, y, &m);
            if (k != AK_DOOR_CLOSED && k != AK_PEACEFUL)
                continue;
            if (i == 0) {
                def->lv = 9, def->at = "adj";
                def->act = (k == AK_DOOR_CLOSED) ? "open"
                           : owed_shk(m) ? "pay" : "chat";
                def->dx = xdir[d], def->dy = ydir[d];
                return;
            }
            if (!found++)
                fd = d;
        }
        if (found == 1) {
            x = u.ux + xdir[fd], y = u.uy + ydir[fd];
            k = adj_kind(x, y, &m);
            def->lv = 10, def->at = "adj";
            def->act = (k == AK_DOOR_CLOSED) ? "open"
                       : owed_shk(m) ? "pay" : "chat";
            def->dx = xdir[fd], def->dy = ydir[fd];
            return;
        }
    }
    /* 6: stairs or ladder underfoot (down needs to reach the floor) */
    if (at_upstairs(u.ux, u.uy)) {
        def->lv = 6, def->at = "here", def->slot = "terrain", def->act = "up";
        return;
    }
    if (at_dnstairs(u.ux, u.uy) && reach) {
        def->lv = 6, def->at = "here", def->slot = "terrain";
        def->act = "down";
        return;
    }
    /* 7: container underfoot; 8: other items underfoot */
    if (reach && objs) {
        boolean cont = FALSE, other = FALSE;

        for (o = level.objects[u.ux][u.uy]; o; o = o->nexthere) {
            if (o == uchain)
                continue;
            if (Is_container(o))
                cont = TRUE;
            else if (o->oclass != FOOD_CLASS)
                other = TRUE;
        }
        if (cont) {
            def->lv = 7, def->at = "here", def->slot = "container";
            def->act = "loot";
            return;
        }
        if (other) {
            def->lv = 8, def->at = "here", def->slot = "items";
            def->act = "pickup";
            return;
        }
    }
    /* 11: nothing */
    def->lv = 11, def->at = (const char *) 0, def->act = "search";
}

/* ------------------------------------------------------------------------
 * INTERACT payload
 * ------------------------------------------------------------------------ */

/* protocol/altar.md: whose altar it is, and what a sacrifice there comes to */
static void
json_altar(b, amsk, here)
struct jb *b;
int amsk;
boolean here;
{
    aligntyp al = Amask2align(amsk & ~AM_SHRINE);
    const char *why, *res = wh_offering(amsk, (struct obj *) 0, &why);

    jb_put(b, "\"altar\":{\"god\":");
    jb_str(b, align_gname(al));
    jb_put(b, ",\"own\":");
    jb_str(b, u_gname());
    jb_printf(b, ",\"r\":\"%s\"", res);
    if (!strcmp(res, "claim"))
        jb_printf(b, ",\"odds\":%d", wh_claim_odds());
    if (al == A_NONE)
        jb_put(b, ",\"moloch\":true");
    if ((amsk & AM_SHRINE) && (Is_astralevel(&u.uz) || Is_sanctum(&u.uz)))
        jb_put(b, ",\"high\":true");
    if (here && wh_claim_angers_priest())
        jb_put(b, ",\"priest\":true");
    jb_put(b, "}");
}

/* protocol/altar.md: what the sacrifice of this very corpse comes to */
static void
json_offering(b, o)
struct jb *b;
struct obj *o;
{
    const char *why,
        *res = wh_offering((int) levl[u.ux][u.uy].altarmask, o, &why);

    jb_printf(b, "\"r\":\"%s\"", res);
    if (why)
        jb_printf(b, ",\"why\":\"%s\"", why);
}

static void
json_terrain(b, reach)
struct jb *b;
boolean reach;
{
    char fbuf[BUFSZ];
    const char *key = terrain_key(u.ux, u.uy);
    const char *feat = dfeature_at(u.ux, u.uy, fbuf);
    struct acts a;

    memset(&a, 0, sizeof a);
    if (!strcmp(key, "stairs_up") || !strcmp(key, "ladder_up"))
        act_add(&a, "up");
    if (!strcmp(key, "stairs_down") || !strcmp(key, "ladder_down"))
        act_add(&a, "down");
    if (!strcmp(key, "fountain") || !strcmp(key, "sink"))
        act_add(&a, "drink");
    if (!strcmp(key, "fountain") || !strcmp(key, "water"))
        act_add(&a, "dip");
    if (!strcmp(key, "sink") && carrying_class(RING_CLASS))
        act_add(&a, "dropring");
    if (!strcmp(key, "throne"))
        act_add(&a, "sit");
    if (!strcmp(key, "altar")) {
        act_add(&a, "offer");
        act_add(&a, "pray");
        if (invent)
            act_add(&a, "drop");
    }
    if (carrying_pick())
        act_add(&a, "dig");
    if (engravable_terrain(key))
        act_add(&a, "engrave");
    if (strcmp(key, "throne"))
        act_add(&a, "sit");
    act_add(&a, "look");

    jb_put(b, "{\"k\":\"terrain\",\"t\":");
    jb_str(b, key);
    jb_printf(b, ",\"g\":%d,\"n\":", back_to_glyph(u.ux, u.uy));
    jb_str(b, feat ? _(feat) : _(defsyms[IS_DOOR(levl[u.ux][u.uy].typ)
                                         ? S_ndoor
                                         : (levl[u.ux][u.uy].typ == CORR)
                                               ? S_corr
                                               : S_room].explanation));
    jb_printf(b, ",\"reach\":%s,", reach ? "true" : "false");
    if (!strcmp(key, "altar")) {
        json_altar(b, (int) levl[u.ux][u.uy].altarmask, TRUE);
        jb_put(b, ",");
    }
    jb_acts(b, &a);
    jb_put(b, "}");
}

/* Can #untrap do anything about a trap of this kind?  The cases of
   trap.c untrap(); for the others it only says that it cannot, so the
   menu shows the action greyed out. */
static boolean
trap_disarmable(t)
struct trap *t;
{
    switch (t->ttyp) {
    case BEAR_TRAP:
    case WEB:
    case LANDMINE:
    case SQKY_BOARD:
    case DART_TRAP:
    case ARROW_TRAP:
        return TRUE;
    default:
        return FALSE;
    }
}

/* The trap that holds monster m where the hero can work on it with #untrap:
   a bear trap or a web is taken off it (disarm_holdingtrap), out of a pit it
   is pulled (help_monster_out).  Far-look tells the player as much ("trapped
   in ..."), and untrap() acts only on a trap the hero knows. */
static struct trap *
trap_holding(m)
struct monst *m;
{
    struct trap *t;

    if (!m->mtrapped || u.utrap || (t = t_at(m->mx, m->my)) == 0 || !t->tseen)
        return (struct trap *) 0;
    return (t->ttyp == BEAR_TRAP || t->ttyp == WEB || is_pit(t->ttyp))
               ? t : (struct trap *) 0;
}

static void
json_trap(b, t)
struct jb *b;
struct trap *t;
{
    struct acts a;

    memset(&a, 0, sizeof a);
    if (trap_disarmable(t))
        act_add(&a, "untrap");
    if ((t->ttyp == HOLE || t->ttyp == TRAPDOOR)
        || ((t->ttyp == PIT || t->ttyp == SPIKED_PIT)
            && uteetering_at_seen_pit(t)))
        act_add(&a, "down");
    act_add(&a, "idtrap");
    act_add(&a, "look");

    jb_printf(b, "{\"k\":\"trap\",\"t\":%d,\"g\":%d,\"n\":", t->ttyp,
              trap_to_glyph(t, rn2_on_display_rng));
    jb_str(b, _(defsyms[trap_to_defsym(t->ttyp)].explanation));
    jb_printf(b, ",\"in\":%s,",
              (u.utrap && (u.utraptype == TT_PIT || u.utraptype == TT_BEARTRAP
                           || u.utraptype == TT_WEB))
                  ? "true" : "false");
    jb_acts(b, &a);
    jb_put(b, "}");
}

static void
json_engr(b, e)
struct jb *b;
struct engr *e;
{
    struct acts a;

    memset(&a, 0, sizeof a);
    act_add(&a, "engrave");
    act_add(&a, "look");
    jb_printf(b, "{\"k\":\"engr\",\"et\":%d,\"n\":", (int) e->engr_type);
    jb_str(b, e->engr_txt);
    jb_put(b, ",");
    jb_acts(b, &a);
    jb_put(b, "}");
}

/* what eating it would do, as the members of a JSON object (protocol/food.md) */
static void
json_food(b, o)
struct jb *b;
struct obj *o;
{
    struct wh_food f;
    int i;

    wh_food_facts(o, &f);
    jb_printf(b, "\"mon\":%d,\"nut\":%d,\"time\":%d,\"after\":%d,\"rot\":%d,"
                 "\"fx\":[",
              f.mon, f.nut, f.time, f.after, f.rot);
    for (i = 0; i < f.n; i++)
        jb_printf(b, "%s[\"%s\",%d]", i ? "," : "", f.k[i], f.pct[i]);
    jb_put(b, "],\"gain\":[");
    for (i = 0; i < f.ngain; i++)
        jb_printf(b, "%s\"%s\"", i ? "," : "", f.gain[i]);
    jb_put(b, "]");
}

/* everything carried that the hero, in this form, can eat */
static void
json_foods(b)
struct jb *b;
{
    struct obj *o;
    int first = 1;

    jb_put(b, "\"foods\":[");
    for (o = invent; o; o = o->nobj) {
        if (!is_edible(o)
            || (o->owornmask & (W_ARMOR | W_TOOL | W_AMUL | W_SADDLE)) != 0)
            continue;
        jb_printf(b, "%s{\"l\":\"%c\",", first ? "" : ",",
                  (o->invlet == '"' || o->invlet == '\\') ? ' ' : o->invlet);
        json_food(b, o);
        if (o->otyp == CORPSE && IS_ALTAR(levl[u.ux][u.uy].typ)
            && !u.uswallow) {
            jb_put(b, ",\"offer\":{");
            json_offering(b, o);
            jb_put(b, "}");
        }
        jb_put(b, "}");
        first = 0;
    }
    jb_put(b, "]");
}

static void
json_obj(b, o)
struct jb *b;
struct obj *o;
{
    struct acts a;
    boolean corpse = (o->otyp == CORPSE) ? TRUE : FALSE;

    memset(&a, 0, sizeof a);
    if (o != uchain)
        act_add(&a, "pickup");
    if (o->oclass != COIN_CLASS && is_edible(o) && !u.usteed)
        act_add(&a, "eat");
    if (corpse)
        act_add(&a, "offer");
    if (corpse && tinnable(o) && carrying(TINNING_KIT))
        act_add(&a, "tin");
    if (Is_container(o)) {
        act_add(&a, "loot");
        act_add(&a, "tip");
    }
    if (Is_box(o)) {
        if (carrying_unlocker())
            act_add(&a, "unlock");
        if (uwep)
            act_add(&a, "force");
        act_add(&a, "untrap");
    }
    if (o->dknown && objtyp_is_callable(o->otyp))
        act_add(&a, "name");
    act_add(&a, "look");

    jb_printf(b, "{\"k\":\"obj\",\"id\":%u,\"g\":%d,\"otyp\":%d,\"c\":%d,"
                 "\"q\":%ld,\"wt\":%d,\"n\":",
              o->o_id, obj_to_glyph(o, rn2_on_display_rng), o->otyp,
              (int) o->oclass, o->quan, (int) o->owt);
    jb_str(b, doname_with_price(o));
    jb_printf(b, ",\"cont\":%s,\"box\":%s,\"corpse\":%s,\"food\":%s,"
                 "\"chain\":%s,",
              Is_container(o) ? "true" : "false",
              Is_box(o) ? "true" : "false", corpse ? "true" : "false",
              (o->oclass == FOOD_CLASS) ? "true" : "false",
              (o == uchain) ? "true" : "false");
    if (o->oclass != COIN_CLASS && is_edible(o)) {
        jb_put(b, "\"eat\":{");
        json_food(b, o);
        jb_put(b, "},");
    }
    if (corpse && IS_ALTAR(levl[u.ux][u.uy].typ)) {
        jb_put(b, "\"offer\":{");
        json_offering(b, o);
        jb_put(b, "},");
    }
    jb_acts(b, &a);
    jb_put(b, "}");
}

static void
json_adjacent(b)
struct jb *b;
{
    int d, x, y, first = 1;
    struct monst *m;
    enum adjkind k;
    struct acts a;
    struct trap *t, *held;

    jb_put(b, "\"adj\":[");
    for (d = 0; d < 8; d++) {
        x = u.ux + xdir[d], y = u.uy + ydir[d];
        if (!isok(x, y) || u.uswallow)
            continue;
        k = adj_kind(x, y, &m);
        memset(&a, 0, sizeof a);
        switch (k) {
        case AK_HOSTILE:
        case AK_PASSIVE:
        case AK_MONSTER:
        case AK_INVIS:
            act_add(&a, "attack");
            if (k != AK_INVIS) {
                act_add(&a, "chat");
                act_add(&a, "kick");
            }
            break;
        case AK_PEACEFUL:
            if (owed_shk(m))
                act_add(&a, "pay");
            act_add(&a, "chat");
            act_add(&a, "attack");
            act_add(&a, "kick");
            break;
        case AK_PET:
            act_add(&a, "move");
            act_add(&a, "chat");
            act_add(&a, "kick");
            break;
        case AK_DOOR_CLOSED:
            act_add(&a, "open");
            if (carrying_unlocker())
                act_add(&a, "unlock");
            act_add(&a, "kick");
            act_add(&a, "untrap");
            break;
        case AK_DOOR_OPEN:
            act_add(&a, "close");
            act_add(&a, "move");
            break;
        case AK_TRAP:
            t = t_at(x, y);
            if (t && t->tseen && trap_disarmable(t))
                act_add(&a, "untrap");
            act_add(&a, "idtrap");
            act_add(&a, "move");
            break;
        case AK_BOULDER:
        case AK_FLOOR:
            act_add(&a, "move");
            /* A known trap that an object lies on can be disarmed as well;
               under a boulder untrap() refuses. */
            t = t_at(x, y);
            if (k == AK_FLOOR && t && t->tseen && trap_disarmable(t))
                act_add(&a, "untrap");
            break;
        default:
            break;
        }
        /* a remembered or sensed glyph has no monster here (m is null) */
        held = m ? trap_holding(m) : (struct trap *) 0;
        if (held)
            act_add(&a, "untrap");
        act_add(&a, "look");
        if (!first)
            jb_put(b, ",");
        first = 0;
        jb_printf(b, "{\"dx\":%d,\"dy\":%d,\"k\":\"%s\",\"g\":%d,", xdir[d],
                  ydir[d], adjkind_names[k], glyph_at(x, y));
        /* the kind of trap: why it cannot be disarmed depends on it */
        if ((k == AK_TRAP || k == AK_FLOOR || k == AK_BOULDER)
            && (t = t_at(x, y)) != 0 && t->tseen) {
            jb_printf(b, "\"t\":%d,", t->ttyp);
            /* covered by an object: the map does not show which trap it is */
            if (k != AK_TRAP) {
                jb_put(b, "\"tn\":");
                jb_str(b, _(defsyms[trap_to_defsym(t->ttyp)].explanation));
                jb_put(b, ",");
            }
        }
        if (m) {
            jb_put(b, "\"n\":");
            jb_str(b, Hallucination ? _("monster") : x_monnam(m, ARTICLE_NONE,
                                                           (char *) 0, 0,
                                                           FALSE));
            jb_printf(b, ",\"threat\":%s,\"still\":%s,\"saddled\":%s,"
                         "\"leashed\":%s,\"saddleable\":%s,",
                      (k == AK_HOSTILE && threatening(m)) ? "true" : "false",
                      (!m->mcanmove || m->msleeping) ? "true" : "false",
                      (k == AK_PET && which_armor(m, W_SADDLE)) ? "true" : "false",
                      m->mleashed ? "true" : "false",
                      (k == AK_PET && !which_armor(m, W_SADDLE)
                       && can_saddle(m)) ? "true" : "false");
        }
        /* protocol/held.md */
        if (held) {
            jb_printf(b, "\"held\":{\"t\":%d,\"n\":", held->ttyp);
            jb_str(b, _(defsyms[trap_to_defsym(held->ttyp)].explanation));
            /* pulling it out of a pit is touching it, with bare hands */
            if (is_pit(held->ttyp) && !uarmg && !Hallucination
                && touch_petrifies(m->data))
                jb_put(b, ",\"stone\":true");
            jb_put(b, "},");
        }
        jb_acts(b, &a);
        jb_put(b, "}");
    }
    jb_put(b, "]");
}

/* The hero's pets, for the interface's avatars (whpet.c, protocol/pet.md). */
static void
json_pets(b)
struct jb *b;
{
    struct wh_petinfo *p;
    int i, n = wh_pets_update(&p);

    jb_put(b, "\"pets\":[");
    for (i = 0; i < n; i++, p++) {
        jb_printf(b, "%s{\"id\":%u,\"g\":%d,\"hp\":%d,\"max\":%d,\"n\":",
                  i ? "," : "", p->id, p->glyph, p->hp, p->hpmax);
        jb_str(b, p->name);
        if (p->away)
            jb_printf(b, ",\"away\":{\"dnum\":%d,\"dlevel\":%d,\"depth\":%d,"
                         "\"branch\":%s}",
                      (int) p->lev.dnum, (int) p->lev.dlevel,
                      (int) depth(&p->lev),
                      (p->lev.dnum != u.uz.dnum) ? "true" : "false");
        else if (!p->seen)
            jb_printf(b, ",\"dir\":%d", p->dir);
        jb_put(b, "}");
    }
    jb_put(b, "]");
}

/*
 * Map features the hero has seen on this level (#35 feedback 15): stairs,
 * ladders, altars, fountains, thrones, sinks, as [x,y,defsym]. The map
 * shows only the top thing on a square, so stairs under an object, a
 * monster or the hero would be missing from the minimap.
 */
static void
json_features(b)
struct jb *b;
{
    int x, y, first = 1;
    schar typ;

    jb_put(b, "\"feat\":[");
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            typ = levl[x][y].typ;
            if (lastseentyp[x][y] != typ
                || (typ != STAIRS && typ != LADDER && typ != ALTAR
                    && typ != FOUNTAIN && typ != THRONE && typ != SINK))
                continue;
            jb_printf(b, "%s[%d,%d,%d]", first ? "" : ",", x, y,
                      glyph_to_cmap(back_to_glyph(x, y)));
            first = 0;
        }
    jb_put(b, "]");
}

/*
 * Where the stairs and ladders the hero has seen lead (protocol/stairs.md):
 * the dungeon branch on the other side, by the name in dungeon.def. A level
 * with a branch staircase has two ways down (or up) that look the same on
 * the map. Under the same rule as json_features(): nothing unseen.
 */
static void
json_stairs(b, dnum)
struct jb *b;
int dnum; /* the branch this level is in */
{
    int x, y, first = 1;
    schar typ;

    jb_put(b, "\"stairs\":[");
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            boolean up = at_upstairs(x, y);

            typ = levl[x][y].typ;
            if (lastseentyp[x][y] != typ || (typ != STAIRS && typ != LADDER)
                || (!up && !at_dnstairs(x, y)))
                continue;
            jb_printf(b, "%s{\"x\":%d,\"y\":%d,\"up\":%s,\"to\":",
                      first ? "" : ",", x, y, up ? "true" : "false");
            jb_str(b, dungeons[(x == sstairs.sx && y == sstairs.sy)
                                   ? sstairs.tolev.dnum
                                   : dnum].dname);
            jb_put(b, "}");
            first = 0;
        }
    jb_put(b, "]");
}

/* The Parting Gift of the Gods, until it has been opened (protocol/gift.md) */
static void
json_gift(b)
struct jb *b;
{
    struct obj *o;

    for (o = fobj; o; o = o->nobj)
        if (WH_PARTING_GIFT(o) && !o->cknown) {
            jb_printf(b, "\"gift\":[%d,%d],", o->ox, o->oy);
            return;
        }
}

static void
json_spells(b)
struct jb *b;
{
    int i;

    jb_put(b, "\"spells\":[");
    for (i = 0; i < MAXSPELL && spellid(i) != NO_SPELL; i++) {
        if (i)
            jb_put(b, ",");
        jb_printf(b, "{\"i\":%d,\"otyp\":%d,\"dir\":%s,\"n\":", i,
                  spellid(i),
                  (objects[spellid(i)].oc_dir != NODIR) ? "true" : "false");
        jb_str(b, nhi18n_objname(spellid(i)) ? nhi18n_objname(spellid(i))
                                              : OBJ_NAME(objects[spellid(i)]));
        jb_put(b, "}");
    }
    jb_put(b, "]");
}

/* protocol/engulf.md: how the engulfer harms the hero, from its attack */
static const char *
engulf_harm(ptr)
struct permonst *ptr;
{
    int i;

    for (i = 0; i < NATTK; i++)
        if (ptr->mattk[i].aatyp == AT_ENGL)
            switch (ptr->mattk[i].adtyp) {
            case AD_DGST:
                return "digest";
            case AD_ACID:
                return "acid";
            case AD_BLND:
                return "blind";
            case AD_COLD:
                return "cold";
            case AD_ELEC:
                return "shock";
            case AD_FIRE:
                return "fire";
            case AD_DISE:
                return "disease";
            default:
                return (ptr == &mons[PM_FOG_CLOUD]) ? "fog" : "debris";
            }
    return "debris";
}

/* protocol/engulf.md: the monster the hero is inside of. The game always
   tells which one it is (x_monnam() names the engulfer even to the blind);
   to a hallucinating hero only a name, another one every time. */
static void
json_engulf(b)
struct jb *b;
{
    struct monst *m = u.ustuck;
    const char *harm;

    if (!u.uswallow || !m)
        return;
    jb_put(b, "\"engulf\":{\"n\":");
    jb_str(b, x_monnam(m, ARTICLE_NONE, (char *) 0, 0, FALSE));
    if (!Hallucination) {
        harm = engulf_harm(m->data);
        jb_printf(b, ",\"id\":%u,\"g\":%d,\"hp\":%d,\"max\":%d,\"harm\":\"%s\"",
                  m->m_id, monsndx(m->data), m->mhp, m->mhpmax, harm);
        /* "thoroughly" and "utterly" digested: what the messages say */
        if (!strcmp(harm, "digest") && !Slow_digestion && u.uswldtim <= 2)
            jb_put(b, ",\"soon\":true");
    }
    jb_put(b, "},");
}

char *
wh_interact_json()
{
    struct jb b;
    struct wh_default def;
    struct obj *o;
    struct trap *t;
    struct engr *e;
    struct acts self;
    const char *trouble, *how, *god;
    int odds;
    boolean reach = can_reach_floor(TRUE);

    memset(&b, 0, sizeof b);
    update_facing();
    compute_default(&def);

    jb_printf(&b, "{\"hx\":%d,\"hy\":%d,\"face\":[%d,%d],\"reach\":%s,"
                  "\"blind\":%s,\"swallowed\":%s,",
              u.ux, u.uy, last_dx, last_dy, reach ? "true" : "false",
              Blind ? "true" : "false", u.uswallow ? "true" : "false");
    json_engulf(&b);

    /* default */
    jb_printf(&b, "\"def\":{\"lv\":%d,\"at\":", def.lv);
    if (def.at)
        jb_str(&b, def.at);
    else
        jb_put(&b, "null");
    jb_printf(&b, ",\"dx\":%d,\"dy\":%d,\"slot\":", def.dx, def.dy);
    if (def.slot)
        jb_str(&b, def.slot);
    else
        jb_put(&b, "null");
    jb_put(&b, ",\"act\":");
    jb_str(&b, def.act);
    jb_put(&b, "},");

    /* self */
    memset(&self, 0, sizeof self);
    act_add(&self, "search");
    act_add(&self, "rest");
    act_add(&self, "chat");
    act_add(&self, "pray");
    if (Upolyd)
        act_add(&self, "monster");
    /* Two weapons (collvey/webhack-engine#46): swapping the wielded and the
       alternate weapon ('x') is always offered. #twoweapon ('X') is offered
       only to a form that can fight with two weapons at all (wield.c
       can_twoweapon(): could_twoweap(), which follows the current form, so
       a polymorphed hero gains or loses it). The same command leaves
       two-weapon combat, and leaving is always allowed (dotwoweapon()), so
       it stays offered while u.twoweap is set. */
    act_add(&self, "swap");
    if (u.twoweap || could_twoweap(youmonst.data))
        act_add(&self, "twoweapon");
    act_add(&self, "look");
    jb_put(&b, "\"self\":{");
    jb_acts(&b, &self);
    /* twoweap: fighting with two weapons now; hands: both the wielded and
       the alternate slot hold something (the interface then puts "two
       weapons" on the first level of the menu; whether the engine accepts
       is still dotwoweapon()'s to say: a shield, a two-hander, ...) */
    jb_printf(&b, ",\"twoweap\":%s,\"hands\":%s",
              u.twoweap ? "true" : "false",
              (uwep && uswapwep) ? "true" : "false");
    /* what the menu points out (protocol/self.md) */
    jb_printf(&b, ",\"enhance\":%d", wh_skills_ready());
    odds = wh_prayer_odds();
    /* a prayer sure to fail is nothing to point out */
    if (odds && (trouble = wh_major_trouble()) != 0) {
        jb_put(&b, ",\"trouble\":");
        jb_str(&b, trouble);
    }
    jb_printf(&b, ",\"prayed\":%ld", wh_prayed_ago());
    jb_printf(&b, ",\"odds\":%d", odds);
    /* how hungry: SATIATED 0, NOT_HUNGRY 1, HUNGRY 2, WEAK 3, FAINTING 4 ... */
    jb_printf(&b, ",\"hunger\":%d", (int) u.uhs);
    /* to whom a prayer here goes (protocol/altar.md) */
    how = wh_pray_to(&god);
    jb_put(&b, ",\"god\":");
    jb_str(&b, god);
    jb_put(&b, ",\"own\":");
    jb_str(&b, u_gname());
    if (*how)
        jb_printf(&b, ",\"praykind\":\"%s\"", how);
    jb_put(&b, "},");

    /* underfoot */
    jb_put(&b, "\"here\":[");
    if (!u.uswallow) {
        json_terrain(&b, reach);
        if ((t = t_at(u.ux, u.uy)) != 0 && t->tseen) {
            jb_put(&b, ",");
            json_trap(&b, t);
        }
        if ((e = engr_at(u.ux, u.uy)) != 0 && e->engr_txt[0]
            && (!Blind || e->engr_type == ENGRAVE
                || e->engr_type == HEADSTONE || e->engr_type == BURN)) {
            jb_put(&b, ",");
            json_engr(&b, e);
        }
        if (floor_objects_known())
            for (o = level.objects[u.ux][u.uy]; o; o = o->nexthere) {
                jb_put(&b, ",");
                json_obj(&b, o);
            }
    }
    jb_put(&b, "],");

    json_adjacent(&b);
    jb_put(&b, ",");
    json_spells(&b);
    jb_put(&b, ",");
    json_features(&b);
    jb_put(&b, ",");
    json_gift(&b);
    json_stairs(&b, u.uz.dnum);
    jb_put(&b, ",");
    json_pets(&b);
    jb_put(&b, ",");
    json_foods(&b);
    jb_put(&b, "}");
    return b.p;
}

/* ------------------------------------------------------------------------
 * Pending action and pre-selection
 * ------------------------------------------------------------------------ */

#define WH_MAXIDS 64

static struct {
    boolean valid;
    char a[32];
    unsigned ids[WH_MAXIDS];
    int nids;
    int dx, dy, dz;
    int spell;
    boolean terrain, trap;
    char lets[WH_MAXIDS]; /* chosen inventory letters, in order; '-' = fingers */
    int key;              /* "cmd": the command key */
    char ext[32];         /* "cmd": or the extended command's name */
    char hand;            /* 'l' / 'r': which ring finger */
    long cnt;             /* "n": this many of the stack, 0 = all of it */
    char line[256];       /* "line": the command line of the action "debug" */
    int xmode;            /* "explore": WHX_* */
    boolean fresh, items; /* "explore": asked just now; stop for objects */
} pending;

static struct {
    boolean active;
    unsigned ids[WH_MAXIDS];
    boolean used[WH_MAXIDS];
    int nids;
    boolean terrain, trap;
    int spell;
    char lets[WH_MAXIDS];
    int letpos;
    char a[32];
    char hand;
    long cnt;
    boolean pos;
    coord cc;
} pre;

static const char *
json_find(json, key)
const char *json, *key;
{
    char pat[48];
    const char *p;

    Sprintf(pat, "\"%s\":", key);
    p = strstr(json, pat);
    return p ? p + strlen(pat) : (const char *) 0;
}

static long
json_int(json, key, dflt)
const char *json, *key;
long dflt;
{
    const char *p = json_find(json, key);

    if (!p)
        return dflt;
    while (*p == ' ')
        p++;
    if (*p != '-' && !digit(*p))
        return dflt;
    return strtol(p, (char **) 0, 10);
}

static boolean
json_bool(json, key)
const char *json, *key;
{
    const char *p = json_find(json, key);

    while (p && *p == ' ')
        p++;
    return (p && !strncmp(p, "true", 4)) ? TRUE : FALSE;
}

void
wh_action_set_json(json)
const char *json;
{
    const char *p;
    int i = 0;

    memset(&pending, 0, sizeof pending);
    pending.spell = -1;
    if (!json)
        return;
    if ((p = json_find(json, "a")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '"') {
            p++;
            while (*p && *p != '"' && i < (int) sizeof pending.a - 1)
                pending.a[i++] = *p++;
        }
    }
    pending.a[i] = '\0';
    /* "explore" (protocol/explore.md) */
    if ((p = json_find(json, "mode")) != 0) {
        while (*p == ' ' || *p == '"')
            p++;
        pending.xmode = !strncmp(p, "find", 4) ? WHX_FIND
                        : !strncmp(p, "rest", 4) ? WHX_REST : WHX_WALK;
    }
    pending.fresh = json_int(json, "fresh", 0L) != 0L;
    pending.items = json_int(json, "items", 0L) != 0L;
    if ((p = json_find(json, "ids")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '[') {
            p++;
            while (*p && *p != ']' && pending.nids < WH_MAXIDS) {
                char *end;
                unsigned long v;

                while (*p == ' ' || *p == ',')
                    p++;
                if (*p == '-' && p[1] == '1') { /* fingers */
                    pending.ids[pending.nids++] = WH_FINGERS_ID;
                    p += 2;
                    continue;
                }
                if (!digit(*p))
                    break;
                v = strtoul(p, &end, 10);
                pending.ids[pending.nids++] = (unsigned) v;
                p = end;
            }
        }
    }
    if ((p = json_find(json, "inv")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '"') {
            p++;
            i = 0;
            while (*p && *p != '"' && i < WH_MAXIDS - 1)
                pending.lets[i++] = *p++;
            pending.lets[i] = 0;
        }
    }
    pending.dx = (int) json_int(json, "dx", 0L);
    pending.dy = (int) json_int(json, "dy", 0L);
    pending.dz = (int) json_int(json, "dz", 0L);
    pending.spell = (int) json_int(json, "sp", -1L);
    pending.terrain = json_bool(json, "terrain");
    pending.trap = json_bool(json, "trap");
    pending.key = (int) json_int(json, "key", 0L);
    pending.cnt = json_int(json, "n", 0L);
    if ((p = json_find(json, "ext")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '"') {
            p++;
            for (i = 0; *p && *p != '"' && i < (int) sizeof pending.ext - 1;)
                pending.ext[i++] = *p++;
            pending.ext[i] = '\0';
        }
    }
    if ((p = json_find(json, "line")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '"') {
            p++;
            for (i = 0; *p && *p != '"' && i < (int) sizeof pending.line - 1;) {
                if (*p == '\\' && p[1])
                    p++; /* \" and \\ */
                pending.line[i++] = *p++;
            }
            pending.line[i] = '\0';
        }
    }
    if ((p = json_find(json, "hand")) != 0) {
        while (*p == ' ')
            p++;
        if (*p == '"' && (p[1] == 'l' || p[1] == 'r'))
            pending.hand = p[1];
    }
    pending.valid = pending.a[0] ? TRUE : FALSE;
}

static void
presel_from_pending()
{
    int i;

    memset(&pre, 0, sizeof pre);
    pre.active = TRUE;
    for (i = 0; i < pending.nids; i++)
        pre.ids[i] = pending.ids[i];
    pre.nids = pending.nids;
    pre.terrain = pending.terrain;
    pre.trap = pending.trap;
    pre.spell = pending.spell;
    Strcpy(pre.lets, pending.lets);
    pre.letpos = 0;
    Strcpy(pre.a, pending.a);
    pre.cnt = pending.cnt > 0L ? pending.cnt : 0L;
    pre.hand = pending.hand;
}

/* do_wear.c: the ring finger chosen with the action, or 0 to ask */
char
wh_presel_hand()
{
    return pre.active ? pre.hand : '\0';
}

/* the yes/no question that belongs to the chosen action is answered */
boolean
wh_presel_act(name)
const char *name;
{
    return (pre.active && !strcmp(pre.a, name)) ? TRUE : FALSE;
}

/* getpos(): the square chosen with the action */
boolean
wh_presel_pos(ccp)
coord *ccp;
{
    if (!pre.active || !pre.pos)
        return FALSE;
    *ccp = pre.cc;
    pre.pos = FALSE;
    return TRUE;
}

/* the function behind a command key or an extended command name */
typedef int NDECL((*wh_cmdfn));

static wh_cmdfn
cmd_func(key, ext)
int key;
const char *ext;
{
    const struct ext_func_tab *e;

    if (ext && *ext) {
        for (e = extcmdlist; e->ef_txt; e++)
            if (!strcmp(e->ef_txt, ext))
                return e->ef_funct;
        return 0;
    }
    if (key <= 0 || key > 255 || key == WH_ACTION_KEY)
        return 0;
    e = Cmd.commands[key & 0xff];
    return e ? e->ef_funct : 0;
}

static void
presel_clear()
{
    memset(&pre, 0, sizeof pre);
    pre.spell = -1;
}

boolean
wh_presel_active()
{
    return pre.active;
}

boolean
wh_presel_is(o)
struct obj *o;
{
    int i;

    if (!pre.active || !o)
        return FALSE;
    for (i = 0; i < pre.nids; i++)
        if (pre.ids[i] == o->o_id)
            return TRUE;
    return FALSE;
}

/* part of a stack (collvey/webhack-client#87): the count sent with the
   action, for the one object it names; asked for once, then forgotten */
long
wh_presel_count()
{
    long n;

    if (!pre.active)
        return 0L;
    n = pre.cnt;
    pre.cnt = 0L;
    return n;
}

/* getobj(): the next chosen inventory object of an acceptable class */
struct obj *
wh_presel_invent(let)
const char *let;
{
    int i;
    struct obj *o;

    if (!pre.active)
        return (struct obj *) 0;
    /* inventory letters, in the order the prompts come */
    while (pre.lets[pre.letpos]) {
        char c = pre.lets[pre.letpos++];

        if (c == '-')
            return (struct obj *) &zeroobj;
        for (o = invent; o; o = o->nobj)
            if (o->invlet == c)
                break;
        if (!o)
            continue;
        if (let && *let && !index(let, ALL_CLASSES) && !index(let, o->oclass)
            && !(o->oclass == COIN_CLASS && index(let, COIN_CLASS)))
            return (struct obj *) 0; /* wrong kind: ask as usual */
        return o;
    }
    for (i = 0; i < pre.nids; i++) {
        if (pre.used[i])
            continue;
        if (pre.ids[i] == WH_FINGERS_ID) {
            pre.used[i] = TRUE;
            return (struct obj *) &zeroobj;
        }
        for (o = invent; o; o = o->nobj)
            if (o->o_id == pre.ids[i])
                break;
        if (!o)
            continue;
        if (let && *let && !index(let, ALL_CLASSES) && !index(let, o->oclass)
            && !(o->oclass == COIN_CLASS && index(let, COIN_CLASS)))
            continue;
        pre.used[i] = TRUE;
        return o;
    }
    return (struct obj *) 0;
}

/* "There is <obj> here; <verb> it?" while acting on a chosen object */
char
wh_presel_ynq(o, q, def)
struct obj *o;
const char *q;
int def;
{
    /* nothing was chosen with the action: ask as usual rather than
       answer "no" for every object (WebHack-Steam#54) */
    if (pre.active
        && (pre.nids || pre.lets[0] || pre.terrain || pre.trap))
        return wh_presel_is(o) ? 'y' : 'n';
    return yn_function(q, ynqchars, (char) def);
}

/* "Drink from the fountain?" / "Dip it into the fountain?" */
char
wh_presel_yn_terrain(q)
const char *q;
{
    if (pre.active)
        return pre.terrain ? 'y' : 'n';
    return yn(q);
}

boolean
wh_presel_trap_only()
{
    return (pre.active && pre.trap) ? TRUE : FALSE;
}

/* shk.c dopay() (WebHack-Steam#57): pay for the chosen inventory item
   alone. -1 when nothing was chosen (the whole bill, as usual); 1 when o is
   the chosen item or lies inside it (a bag's unpaid contents); 0 when o is
   some other item on the bill. */
int
wh_presel_pay(o)
struct obj *o;
{
    struct obj *top;

    if (!pre.active || (!pre.lets[0] && !pre.nids))
        return -1;
    for (top = o; top; top = top->ocontainer) {
        if (wh_presel_is(top)
            || (top->where == OBJ_INVENT && top->invlet
                && index(pre.lets, top->invlet)))
            return 1;
        if (top->where != OBJ_CONTAINED)
            break;
    }
    return 0;
}

boolean
wh_presel_spell(no)
int *no;
{
    if (!pre.active || pre.spell < 0 || pre.spell >= MAXSPELL
        || spellid(pre.spell) == NO_SPELL)
        return FALSE;
    *no = pre.spell;
    pre.spell = -1;
    return TRUE;
}

/* object menus (pickup, loot, tip): how many of the given entries were
   chosen; marks them in sel[] */
int
wh_presel_menu(objs, n)
struct obj **objs;
int n;
{
    int i, k = 0;

    if (!pre.active || !pre.nids)
        return 0;
    for (i = 0; i < n; i++)
        if (wh_presel_is(objs[i]))
            k++;
    return k;
}

/* ------------------------------------------------------------------------
 * Execution
 * ------------------------------------------------------------------------ */

static char
dirkey(dx, dy, dz)
int dx, dy, dz;
{
    int d;

    if (dz > 0)
        return '>';
    if (dz < 0)
        return '<';
    if (!dx && !dy)
        return Cmd.spkeys[NHKF_GETDIR_SELF];
    d = xytod(dx, dy);
    return (d < 0) ? '\0' : Cmd.dirchars[d];
}

/* ------------------------------------------------------------------------
 * "travel": one step of the way to a square clicked (protocol/travel.md)
 *
 * The travel command's own search and rules, a step per action so that every
 * step is drawn. A square next to the hero is the direction key, whatever is
 * on it: what comes of it is the game's to say.
 * ------------------------------------------------------------------------ */

#define TV_NONE 0 /* no step */
#define TV_KEY 1  /* the direction key */
#define TV_STEP 2 /* a travelling step */

static struct {
    boolean active, guess, mention;
    int gx, gy, fx, fy, tx, ty; /* the goal, before the step, after it */
    d_level lev;
    uchar been[COLNO][ROWNO];
} tv;

/* the next step from where the hero is, in u.dx and u.dy */
static int
travel_next(fresh)
boolean fresh;
{
    int dx = tv.gx - u.ux, dy = tv.gy - u.uy, r;
    boolean key = FALSE;

    tv.guess = FALSE;
    if ((!dx && !dy) || !isok(tv.gx, tv.gy))
        return TV_NONE;
    if (abs(dx) <= 1 && abs(dy) <= 1) {
        struct rm *lev = &levl[tv.gx][tv.gy];
        struct monst *m = m_at(tv.gx, tv.gy);
        unsigned run = context.run;
        boolean may;

        context.run = 0;
        may = test_move(u.ux, u.uy, dx, dy, TEST_MOVE);
        context.run = run;
        /* the last step is taken like a click beside the hero; only water and
           lava, asked for from afar, end the walk at their edge */
        key = fresh || Levitation || Flying || is_clinger(youmonst.data)
                  || !is_pool_or_lava(tv.gx, tv.gy) || !lev->seenv;
        /* a slant the game refuses at a door (or to a grid bug): around the
           corner. Not to somebody who stands there: that is an attack */
        if (!(dx && dy
              && (NODIAG(u.umonnum)
                  || (!may && (IS_DOOR(lev->typ)
                               || IS_DOOR(levl[u.ux][u.uy].typ))))
              && !(m && canspotmon(m))
              && !glyph_is_invisible(lev->glyph))) {
            u.dx = dx, u.dy = dy;
            return key ? TV_KEY : TV_NONE;
        }
    }
    r = wh_travel_dir(tv.gx, tv.gy);
    tv.guess = (r == 2);
    /* a guess has no memory, and could go to and fro */
    if (r && !(tv.guess && tv.been[u.ux + u.dx][u.uy + u.dy])
        && !wh_shut(u.ux + u.dx, u.uy + u.dy))
        return TV_STEP;
    u.dx = dx, u.dy = dy;
    return key ? TV_KEY : TV_NONE;
}

static int
travel_begin(dx, dy, fresh)
int dx, dy;
boolean fresh;
{
    int k;

    if (fresh)
        (void) memset((genericptr_t) tv.been, 0, sizeof tv.been);
    if (!tv.active)
        tv.mention = iflags.mention_walls;
    tv.active = TRUE;
    tv.gx = u.ux + dx, tv.gy = u.uy + dy;
    tv.fx = u.ux, tv.fy = u.uy;
    tv.been[u.ux][u.uy] = 1;
    assign_level(&tv.lev, &u.uz);
    if (u.uswallow && (dx || dy)) {
        u.dx = sgn(dx), u.dy = sgn(dy);
        k = TV_KEY;
    } else
        k = travel_next(fresh);
    tv.tx = u.ux + u.dx, tv.ty = u.uy + u.dy;
    /* a click is an order: when the square does not let the hero in, the game
       says why, as with the option mention_walls */
    if (k == TV_KEY)
        iflags.mention_walls = TRUE;
    return k;
}

static int
travel_step()
{
    boolean oldpick = context.nopick;

    u.dz = 0;
    u.tx = tv.gx, u.ty = tv.gy; /* pickup(): passing over things is silent */
    context.run = 8;
    /* domove() with nopick does not change places with a pet */
    context.nopick = !flags.pickup && !m_at(u.ux + u.dx, u.uy + u.dy);
    context.mv = FALSE;
    context.move = 1;
    u.umoved = FALSE;
    domove();
    context.nopick = oldpick;
    context.run = 0;
    context.mv = context.travel = context.travel1 = FALSE;
    return context.move ? 1 : 0;
}

/* TRAVEL, the answer to the last step (caller frees), or NULL */
char *
wh_travel_json()
{
    char *buf;
    int ux = u.ux, uy = u.uy, n = 0, k;
    schar dx = u.dx, dy = u.dy;
    size_t len;

    if (!tv.active)
        return (char *) 0;
    tv.active = FALSE;
    iflags.mention_walls = tv.mention;
    buf = (char *) alloc(32 + 12 * (COLNO + ROWNO) * 2);
    Strcpy(buf, "{\"on\":");
    if (!on_level(&tv.lev, &u.uz) || u.uswallow
        /* it did not move, or landed somewhere else */
        || (ux == tv.fx && uy == tv.fy) || ux != tv.tx || uy != tv.ty
        || (ux == tv.gx && uy == tv.gy)
        || (k = travel_next(FALSE)) == TV_NONE) {
        Strcat(buf, "false}");
    } else {
        /* the rest of the way, for the map: the search again from each square */
        Strcat(buf, "true,\"path\":[");
        len = strlen(buf);
        for (;;) {
            u.ux += u.dx, u.uy += u.dy;
            Sprintf(buf + len, "%s[%d,%d]", n ? "," : "", u.ux, u.uy);
            len += strlen(buf + len);
            if (k == TV_KEY || ++n >= (COLNO + ROWNO) * 2 - 1 || tv.guess)
                break;
            if ((k = travel_next(FALSE)) == TV_NONE)
                break;
        }
        Strcpy(buf + len, "]}");
        u.ux = ux, u.uy = uy;
    }
    u.dx = dx, u.dy = dy;
    return buf;
}

/* click_to_cmd(): attack and plain moves go through the normal movement
   code; everything else runs the hidden #whaction command */
const char *
wh_action_cmd()
{
    static char cmd[4];
    struct wh_default def;
    const char *act = pending.a;
    int dx = pending.dx, dy = pending.dy;

    cmd[0] = cmd[1] = cmd[2] = cmd[3] = '\0';
    if (!pending.valid)
        return cmd;
    if (!strcmp(act, "default")) {
        compute_default(&def);
        act = def.act;
        dx = def.dx, dy = def.dy;
        if (!strcmp(act, "attack")) {
            if (!strcmp(def.at, "engulf"))
                dx = 1, dy = 0; /* any direction hits the engulfer */
            cmd[0] = Cmd.spkeys[NHKF_FIGHT];
            cmd[1] = dirkey(dx, dy, 0);
            pending.valid = FALSE;
            return cmd;
        }
        /* keep the resolved action for dowhaction() */
        Strcpy(pending.a, act);
        pending.dx = dx, pending.dy = dy;
        pending.terrain = !strcmp(act, "up") || !strcmp(act, "down");
        pending.nids = 0;
        /* the default target underfoot is chosen, exactly as when its
           row is picked from the floor panel: without this, looting
           answered "no" to "There is a box here, loot it?" and fell
           through to "Loot in what direction?" (WebHack-Steam#54) */
        if (def.at && !strcmp(def.at, "here")
            && (!strcmp(act, "loot") || !strcmp(act, "pickup"))) {
            struct obj *o;
            boolean loot = !strcmp(act, "loot");

            for (o = level.objects[u.ux][u.uy];
                 o && pending.nids < WH_MAXIDS; o = o->nexthere) {
                if (o == uchain)
                    continue;
                if (loot ? Is_container(o)
                         : (!Is_container(o) && o->oclass != FOOD_CLASS))
                    pending.ids[pending.nids++] = o->o_id;
            }
        }
    }
    if (!strcmp(pending.a, "attack") && (dx || dy)) {
        cmd[0] = Cmd.spkeys[NHKF_FIGHT];
        cmd[1] = dirkey(dx, dy, 0);
        pending.valid = FALSE;
        return cmd;
    }
    if (!strcmp(pending.a, "move") && (dx || dy)) {
        cmd[0] = dirkey(dx, dy, 0);
        pending.valid = FALSE;
        return cmd;
    }
    /* 一直走: the run prefix and the direction, as "G" and a direction
       key do (collvey/webhack-client#87: no mouse way to run) */
    if (!strcmp(pending.a, "run") && (dx || dy)) {
        cmd[0] = Cmd.spkeys[NHKF_RUN];
        cmd[1] = dirkey(dx, dy, 0);
        pending.valid = FALSE;
        return cmd;
    }
    if (!strcmp(pending.a, "travel")) {
        int k = travel_begin(dx, dy, pending.fresh);

        if (k == TV_KEY) {
            cmd[0] = dirkey(u.dx, u.dy, 0);
            pending.valid = FALSE;
            return cmd;
        }
        pending.cnt = k;
    }
    cmd[0] = (char) WH_ACTION_KEY;
    return cmd;
}

static char qbuf[8];

/* put a direction (or nothing) in front of the command's own prompts */
static void
queue_dir(dx, dy, dz)
int dx, dy, dz;
{
    qbuf[0] = dirkey(dx, dy, dz);
    qbuf[1] = '\0';
    wh_queue_keys(qbuf);
}

static boolean
is(a, name)
const char *a, *name;
{
    return !strcmp(a, name) ? TRUE : FALSE;
}

static int pending_key;
static char pending_ext[32];

/*
 * LOOKAT "objs" and "under" (protocol/look.md): what lies on a square that
 * shows an object, top first, and what is under the things there (stairs, a
 * trap the hero knows, an altar ...). Left out when what is on top hides the
 * rest (a boulder), and when the object shown is not the one that lies there
 * (a mimic, hallucination).
 *
 * Out of sight ("seen":false) it is what the hero saw there: a square whose
 * picture still is the thing on top, and that has been in view before (seenv;
 * an object only detected has not). When the top has changed since, nothing
 * is told, as it is not known.
 *
 * The names are those of a thing seen from afar: asking teaches the hero
 * nothing.
 */
static void
json_floor_objs(b, x, y, glyph)
struct jb *b;
int x, y, glyph;
{
    struct obj *o = level.objects[x][y];
    struct trap *t;
    const char *key, *feat;
    char fbuf[BUFSZ];
    boolean seen = !Blind && cansee(x, y);
    int n = 0;

    if (!o || Hallucination || u.uswallow || (!seen && !levl[x][y].seenv)
        || covers_objects(x, y) || o->otyp == BOULDER
        || (!glyph_is_object(glyph) && !glyph_is_statue(glyph))
        || obj_to_glyph(o, rn2_on_display_rng) != glyph)
        return;
    jb_printf(b, ",\"seen\":%s,\"objs\":[", seen ? "true" : "false");
    for (; o; o = o->nexthere) {
        jb_printf(b, "%s{\"id\":%u,\"g\":%d,\"otyp\":%d,\"c\":%d,\"q\":%ld,"
                     "\"n\":",
                  n++ ? "," : "", o->o_id,
                  obj_to_glyph(o, rn2_on_display_rng), o->otyp,
                  (int) o->oclass, o->quan);
        jb_str(b, distant_name(o, doname));
        jb_put(b, "}");
    }
    jb_put(b, "],\"under\":[");
    n = 0;
    t = t_at(x, y);
    if (t && t->tseen) {
        jb_printf(b, "{\"k\":\"trap\",\"g\":%d,\"cm\":%d,\"n\":",
                  trap_to_glyph(t, rn2_on_display_rng),
                  trap_to_defsym(t->ttyp));
        jb_str(b, _(defsyms[trap_to_defsym(t->ttyp)].explanation));
        jb_put(b, "}");
        n++;
    }
    /* the ground itself, when it is more than ground */
    key = terrain_key(x, y);
    if (levl[x][y].seenv && strcmp(key, "floor") && strcmp(key, "corridor")
        && strcmp(key, "doorway") && strcmp(key, "air")
        && (feat = dfeature_at(x, y, fbuf)) != 0) {
        int g = back_to_glyph(x, y);

        jb_printf(b, "%s{\"k\":\"terrain\",\"g\":%d,\"cm\":%d,\"n\":",
                  n ? "," : "", g, glyph_is_cmap(g) ? glyph_to_cmap(g) : -1);
        jb_str(b, _(feat));
        jb_put(b, "}");
    }
    jb_put(b, "]");
}

/*
 * LOOKAT (#35 feedback): what the hero knows is at <x,y>, in the words of
 * the far-look command (;). Answered while the engine waits for a command;
 * takes no time and prints nothing.
 */
char *
wh_lookat_json(json)
const char *json;
{
    struct jb b;
    int x = json ? (int) json_int(json, "x", -1L) : -1;
    int y = json ? (int) json_int(json, "y", -1L) : -1;
    int glyph = NO_GLYPH, found = 0;
    char out[BUFSZ], pre[BUFSZ];
    const char *first = 0, *text = "", *kind = "other";
    struct permonst *pm = 0;
    coord cc;

    memset(&b, 0, sizeof b);
    out[0] = 0;
    if (isok(x, y)) {
        cc.x = x, cc.y = y;
        glyph = glyph_at(x, y);
        Sprintf(pre, "%s        ", encglyph(glyph));
        /* the specific name (lookat), as far-look shows it in parentheses;
           the symbol's whole explanation only when that is empty */
        {
            static char name[BUFSZ];
            char monbuf[BUFSZ];

            name[0] = monbuf[0] = 0;
            if (glyph != cmap_to_glyph(S_stone))
                (void) lookat(x, y, name, monbuf);
            if (name[0]) {
                text = name;
            } else {
                found = do_screen_description(cc, TRUE, 0, out, &first, &pm);
                if (found)
                    text = !strncmp(out, pre, strlen(pre)) ? out + strlen(pre)
                                                           : out;
            }
        }
        if (x == u.ux && y == u.uy)
            kind = "self";
        else if (glyph_is_invisible(glyph))
            kind = "invis";
        else if (glyph_is_monster(glyph) || glyph_is_warning(glyph))
            kind = "mon";
        else if (glyph_is_statue(glyph) || glyph_is_object(glyph))
            kind = "obj";
        else if (glyph_is_trap(glyph))
            kind = "trap";
        else if (glyph_is_cmap(glyph))
            kind = (glyph == cmap_to_glyph(S_stone)) ? "unknown" : "terrain";
    }
    jb_printf(&b, "{\"x\":%d,\"y\":%d,\"g\":%d,\"k\":\"%s\",\"oc\":%d,"
                  "\"cm\":%d,\"text\":",
              x, y, glyph, kind,
              glyph_is_statue(glyph) ? ROCK_CLASS
              : glyph_is_object(glyph) ? (int) objects[glyph_to_obj(glyph)].oc_class
              : -1,
              glyph_is_cmap(glyph) ? glyph_to_cmap(glyph)
              : glyph_is_trap(glyph) ? trap_to_defsym(glyph_to_trap(glyph))
              : -1);
    jb_str(&b, text);
    if (isok(x, y))
        json_floor_objs(&b, x, y, glyph);
    /* protocol/altar.md. As far-look has it: a mimic's altar is no different,
       and on the Astral Plane one must stand beside it to tell whose it is */
    if (isok(x, y) && glyph_is_cmap(glyph) && glyph_to_cmap(glyph) == S_altar
        && !(Is_astralevel(&u.uz) && distu(x, y) > 2)) {
        struct monst *m = m_at(x, y);

        jb_put(&b, ",");
        json_altar(&b, (m && has_mcorpsenm(m)
                        && M_AP_TYPE(m) == M_AP_FURNITURE
                        && m->mappearance == S_altar)
                           ? (int) MCORPSENM(m)
                           : (int) levl[x][y].altarmask, FALSE);
    }
    jb_put(&b, "}");
    return b.p;
}

/* ------------------------------------------------------------------------
 * The maps of other levels (protocol/level-maps.md)
 *
 * A level the hero has left lies in its level file, with what the hero
 * remembers of it (levl[][].glyph, lastseentyp). LEVELS lists those levels;
 * LEVEL_MAP reads one of them, and nothing of it stays in the game's state.
 * ------------------------------------------------------------------------ */

/* Can this level's map be shown? Not one the hero has forgotten (amnesia):
   its file still has the old map, which goto_level() wipes on return. */
static boolean
level_remembered(ledger)
int ledger;
{
    return (ledger > 0 && ledger <= maxledgerno()
            && (level_info[ledger].flags & LFILE_EXISTS)
            && (level_info[ledger].flags & VISITED)
            && !(level_info[ledger].flags & FORGOTTEN))
               ? TRUE : FALSE;
}

static void
json_level_id(b, lev)
struct jb *b;
d_level *lev;
{
    jb_printf(b, "\"dnum\":%d,\"dlevel\":%d,\"depth\":%d,\"branch\":",
              (int) lev->dnum, (int) lev->dlevel, (int) depth(lev));
    jb_str(b, dungeons[lev->dnum].dname);
}

/* ------------------------------------------------------------------------
 * SKILLS: the skills panel (protocol/skills.md)
 * ------------------------------------------------------------------------ */

/* set by the interface's first query: it has a panel, so #enhance opens it */
static boolean skills_panel = FALSE;

/* win/headless/winheadless.c */
extern void FDECL(headless_skills, (const char *));

char *
wh_skills_json(open)
boolean open;
{
    struct jb b;
    int i, r, n = 0, m, hit, dam, sp, held;

    skills_panel = TRUE;
    memset(&b, 0, sizeof b);
    jb_printf(&b, "{\"open\":%s,\"points\":%d,\"list\":[",
              open ? "true" : "false", u.weapon_slots);
    held = uwep_skill_type();
    for (i = P_NONE + 1; i < P_NUM_SKILLS; i++) {
        boolean spell = (i >= P_FIRST_SPELL && i <= P_LAST_SPELL);

        if (P_RESTRICTED(i))
            continue;
        sp = spell ? wh_school_spell(i) : -1;
        jb_printf(&b, "%s{\"id\":%d,\"k\":\"%s\",\"n\":", n++ ? "," : "", i,
                  spell ? "spell" : i == P_RIDING ? "riding"
                  : i == P_TWO_WEAPON_COMBAT ? "two"
                  : i == P_BARE_HANDED_COMBAT ? "hands" : "weapon");
        jb_str(&b, wh_skill_name(i));
        jb_printf(&b,
                  ",\"g\":%d,\"r\":%d,\"max\":%d,\"at\":%d,\"from\":%d,"
                  "\"need\":%d,\"can\":%s,\"use\":%s",
                  (i == held && uwep && !u.twoweap)
                      ? obj_to_glyph(uwep, rn2_on_display_rng)
                      : objnum_to_glyph(wh_skill_object(i)),
                  P_SKILL(i), P_MAX_SKILL(i), P_ADVANCE(i),
                  practice_needed_to_advance(P_SKILL(i) - 1),
                  practice_needed_to_advance(P_SKILL(i)),
                  can_advance(i, FALSE) ? "true" : "false",
                  (i == held || (i == P_RIDING && u.usteed)) ? "true"
                                                             : "false");
        if (sp >= 0) {
            jb_put(&b, ",\"sp\":");
            jb_str(&b, nhi18n_objname(spellid(sp)) ? nhi18n_objname(spellid(sp))
                                               : OBJ_NAME(objects[spellid(sp)]));
        }
        /* each level: [level, slots, to-hit, damage] or [level, slots, fail%] */
        jb_put(&b, ",\"lv\":[");
        m = 0;
        /* martial artists start at Basic: nothing below it */
        for (r = (i == P_BARE_HANDED_COMBAT
                  && P_MAX_SKILL(i) > P_EXPERT) ? P_BASIC : P_UNSKILLED;
             r <= P_MAX_SKILL(i); r++) {
            jb_printf(&b, "%s[%d,%d", m++ ? "," : "", r,
                      r > P_UNSKILLED ? wh_skill_cost(i, r) : 0);
            if (wh_skill_bonus(i, r, &hit, &dam))
                jb_printf(&b, ",%d,%d", hit, dam);
            else if (sp >= 0)
                jb_printf(&b, ",%d", wh_spell_fail_at(sp, i, r));
            jb_put(&b, "]");
        }
        jb_put(&b, "]}");
    }
    jb_put(&b, "]}");
    return b.p;
}

boolean
wh_skills_open()
{
    char *a;

    if (!skills_panel)
        return FALSE;
    if ((a = wh_skills_json(TRUE)) != 0) {
        headless_skills(a);
        free(a);
    }
    return TRUE;
}

/* ------------------------------------------------------------------------
 * HERO: everything about the hero, for the hero's page (protocol/hero.md)
 *
 * What the game keeps to itself (nutrition, luck, the gods' mood, how long
 * an effect still lasts) is told: it is the hero's own body and soul. What an
 * item the hero has not identified does is not: that would name the item.
 * ------------------------------------------------------------------------ */

static boolean
hero_knows(o)
struct obj *o;
{
    return (boolean) (o->dknown && objects[o->otyp].oc_name_known);
}

/* the worn, wielded or carried things that give property p: how many the hero
   knows to do so; their names go to b (0: only count) */
static int
hero_givers(b, p, hidden)
struct jb *b;
int p;
boolean *hidden;
{
    struct obj *o, *art;
    long ext = u.uprops[p].extrinsic;
    int n = 0;

    *hidden = FALSE;
    if (!ext)
        return 0;
    art = what_gives(&u.uprops[p].extrinsic);
    for (o = invent; o; o = o->nobj) {
        if (o != art
            && !((o->owornmask & ext) && (int) objects[o->otyp].oc_oprop == p))
            continue;
        if (!hero_knows(o)) {
            *hidden = TRUE;
            continue;
        }
        if (b) {
            jb_put(b, n ? "," : "");
            jb_str(b, xname(o));
        }
        n++;
    }
    return n;
}

/* average nutrition used in 20 turns, as gethungry() takes it */
static int
hero_hunger20()
{
    int n = 0;

    if (u.uinvulnerable)
        return 0;
    if ((carnivorous(youmonst.data) || herbivorous(youmonst.data)
         || metallivorous(youmonst.data)) && !Slow_digestion)
        n += 20;
    if (HRegeneration & ~FROMFORM || ERegeneration & ~(W_ARTI | W_WEP))
        n += 10;
    if (near_capacity() > SLT_ENCUMBER)
        n += 10;
    if (Hunger)
        n += 10;
    if (HConflict || (EConflict & ~W_ARTI))
        n += 10;
    if (uleft && (uleft->spe || !objects[uleft->otyp].oc_charged))
        n++;
    if (uright && (uright->spe || !objects[uright->otyp].oc_charged))
        n++;
    if (uamul)
        n++;
    if (u.uhave.amulet)
        n++;
    return n;
}

/* set by the interface's first query: it has the page, so ^X opens it */
static boolean hero_page = FALSE;

/* win/headless/winheadless.c */
extern void FDECL(headless_hero, (const char *));

static struct jb *lines_to;
static int lines_n;

static void
hero_line(line)
const char *line;
{
    jb_put(lines_to, lines_n++ ? "," : "");
    jb_str(lines_to, line);
}

/* ,"key":[sentences of ^X] */
static void
hero_lines(b, key, what)
struct jb *b;
const char *key;
int what;
{
    jb_printf(b, ",\"%s\":[", key);
    lines_to = b;
    lines_n = 0;
    wh_enlighten(what, hero_line);
    jb_put(b, "]");
}

boolean
wh_hero_open()
{
    char *a;

    if (!hero_page)
        return FALSE;
    if ((a = wh_hero_json(TRUE)) != 0) {
        headless_hero(a);
        free(a);
    }
    return TRUE;
}

char *
wh_hero_json(open)
boolean open;
{
    static const char *const attrs[A_MAX] = { "str", "int", "wis",
                                              "dex", "con", "cha" };
    struct jb b;
    struct obj *o;
    int i, n, p, q, lvl, female = (Upolyd ? u.mfemale : flags.female) ? 1 : 0;
    int wc = weight_cap(), wt = inv_weight() + wc;
    boolean race, hidden, known = TRUE;
    long kills = 0L, c;
    char buf[BUFSZ];

    hero_page = TRUE;
    memset(&b, 0, sizeof b);
    jb_printf(&b, "{\"open\":%s,\"name\":", open ? "true" : "false");
    jb_str(&b, plname);
    jb_put(&b, ",\"title\":");
    jb_str(&b, rank_of(u.ulevel, Role_switch, female));
    jb_put(&b, ",\"role\":");
    jb_str(&b, _((female && urole.name.f) ? urole.name.f : urole.name.m));
    jb_put(&b, ",\"race\":");
    jb_str(&b, _(urace.noun));
    jb_printf(&b, ",\"rolec\":\"%s\",\"racec\":\"%s\",\"female\":%d",
              urole.filecode, urace.filecode, female);
    if (Upolyd) {
        jb_put(&b, ",\"form\":");
        jb_str(&b, PM_DISPLAY_NAME(u.umonnum));
        jb_printf(&b, ",\"formt\":%d,\"mh\":%d,\"mhmax\":%d,\"hd\":%d",
                  u.mtimedone, u.mh, u.mhmax, (int) mons[u.umonnum].mlevel);
    }
    jb_printf(&b, ",\"xl\":%d,\"xp\":%ld,\"xpfrom\":%ld,\"xpnext\":%ld",
              u.ulevel, u.uexp, newuexp(u.ulevel - 1),
              u.ulevel < MAXULEV ? newuexp(u.ulevel) : 0L);
    jb_printf(&b, ",\"hp\":%d,\"hpmax\":%d,\"pw\":%d,\"pwmax\":%d,"
                  "\"ac\":%d,\"turn\":%ld,\"deepest\":%d,\"deaths\":%d",
              u.uhp, u.uhpmax, u.uen, u.uenmax, u.uac, moves,
              (int) deepest_lev_reached(FALSE), u.umortality);
    /* as born; the alignment without a helm of opposite alignment */
    jb_printf(&b, ",\"female0\":%d,\"alignb\":%d,\"gold\":%ld",
              flags.initgend ? 1 : 0, (int) u.ualignbase[A_CURRENT],
              money_cnt(invent));
    hero_lines(&b, "now", WH_ENL_NOW);
    hero_lines(&b, "more", WH_ENL_MORE);
    hero_lines(&b, "pickup", WH_ENL_PICKUP);

    /* attributes: now, the best they were, the race's limit; practice */
    jb_put(&b, ",\"attr\":[");
    for (i = 0; i < A_MAX; i++) {
        int cur = ACURR(i);

        if (i == A_STR && cur > 18)
            Sprintf(buf, cur > STR18(100) ? "%d" : cur == STR18(100)
                          ? "18/**" : "18/%02d",
                    cur > STR18(100) ? cur - 100 : cur - 18);
        else
            Sprintf(buf, "%d", cur);
        jb_printf(&b, "%s{\"id\":\"%s\",\"v\":\"%s\",\"n\":%d,\"base\":%d,"
                      "\"peak\":%d,\"max\":%d,\"ex\":%d}",
                  i ? "," : "", attrs[i], buf, cur, ABASE(i), AMAX(i),
                  ATTRMAX(i), (i == A_INT || i == A_CHA) ? 0 : AEXE(i));
    }
    jb_put(&b, "]");

    /* the body: food and load */
    jb_printf(&b, ",\"food\":%d,\"hs\":%d,\"food20\":%d,\"wt\":%d,"
                  "\"cap\":%d,\"load\":%d",
              u.uhunger, u.uhs, hero_hunger20(), wt, wc, near_capacity());

    /* the soul: alignment, luck, prayer, the gods */
    jb_printf(&b, ",\"align\":%d,\"align0\":%d,\"record\":%d,\"luck\":%d,"
                  "\"luckitem\":%d,\"anger\":%d,\"pray\":%d,\"prayed\":%ld,"
                  "\"odds\":%d,\"crowned\":%d,\"hell\":%s,\"gods\":[",
              (int) u.ualign.type, (int) u.ualignbase[A_ORIGINAL],
              u.ualign.record, (int) Luck, (int) u.moreluck, u.ugangr,
              u.ublesscnt, wh_prayed_ago(), wh_prayer_odds(),
              (int) u.uevent.uhand_of_elbereth, Inhell ? "true" : "false");
    for (i = 1; i >= -1; i--) {
        jb_put(&b, i < 1 ? "," : "");
        jb_str(&b, align_gname((aligntyp) i));
    }
    jb_put(&b, "]");

    /* properties: what the hero is, can do, or suffers from */
    jb_put(&b, ",\"props\":[");
    for (p = 1, n = 0; p <= LAST_PROP; p++) {
        long in = u.uprops[p].intrinsic, ext = u.uprops[p].extrinsic;
        int given = hero_givers((struct jb *) 0, p, &hidden), m = 0;
        long mine = in & ~(long) TIMEOUT;

        if (p == JUMPING && Role_if(PM_KNIGHT))
            mine |= FROMEXPER;
        if (!in && !mine && (!ext || (!given && hidden)))
            continue;
        jb_printf(&b, "%s{\"p\":%d,\"src\":[", n++ ? "," : "", p);
        /* what is there from level 1 is marked as gained too (adjabil()) */
        for (i = 0; wh_innate(i, &q, &lvl, &race); i++)
            if (q == p && lvl == 1 && (mine & (race ? FROMRACE : FROMEXPER)))
                mine &= ~(long) FROMOUTSIDE;
        if (mine & FROMEXPER)
            jb_printf(&b, "%s\"role\"", m++ ? "," : "");
        if (mine & FROMRACE)
            jb_printf(&b, "%s\"race\"", m++ ? "," : "");
        if (mine & FROMOUTSIDE)
            jb_printf(&b, "%s\"gained\"", m++ ? "," : "");
        /* the hero's own shape has some too: those are the role's or race's */
        if ((mine & FROMFORM) && (Upolyd || !(mine & INTRINSIC)))
            jb_printf(&b, "%s\"form\"", m++ ? "," : "");
        if (given || (ext && !hidden))
            jb_printf(&b, "%s\"item\"", m++ ? "," : "");
        jb_put(&b, "]");
        if (given) {
            jb_put(&b, ",\"by\":[");
            (void) hero_givers(&b, p, &hidden);
            jb_put(&b, "]");
        }
        if (in & TIMEOUT)
            jb_printf(&b, ",\"t\":%ld", in & TIMEOUT);
        if (u.uprops[p].blocked)
            jb_put(&b, ",\"off\":1");
        if (p == FAST && (given || (in & TIMEOUT)))
            jb_put(&b, ",\"lv\":2"); /* very fast */
        if (p == PROTECTION && u.ublessed)
            jb_printf(&b, ",\"lv\":%d", u.ublessed);
        jb_put(&b, "}");
    }
    jb_put(&b, "]");
    if (u.ulycn >= LOW_PM) {
        jb_put(&b, ",\"lycan\":");
        jb_str(&b, PM_DISPLAY_NAME(u.ulycn));
    }

    /* what role and race give, and when */
    jb_put(&b, ",\"innate\":[");
    for (i = 0; wh_innate(i, &p, &lvl, &race); i++)
        jb_printf(&b, "%s[%d,%d,%d]", i ? "," : "", p, lvl, race ? 1 : 0);
    jb_put(&b, "]");

    /* fighting: what is known to add up */
    for (o = invent; o; o = o->nobj)
        if ((o->owornmask & (W_ARMOR | W_RING | W_AMUL)) && !hero_knows(o))
            known = FALSE;
    jb_printf(&b, ",\"speed\":%d,\"hit\":%d,\"dam\":%d",
              (int) youmonst.data->mmove, abon(), dbon());
    if (known)
        jb_printf(&b, ",\"hitinc\":%d,\"daminc\":%d,\"mc\":%d", u.uhitinc,
                  u.udaminc, magic_negation(&youmonst));
    jb_put(&b, ",\"armor\":[");
    for (o = invent, n = 0; o; o = o->nobj)
        if (o->owornmask & W_ARMOR) {
            jb_printf(&b, "%s{\"g\":%d,\"n\":", n++ ? "," : "",
                      obj_to_glyph(o, rn2_on_display_rng));
            jb_str(&b, xname(o));
            if (o->known)
                jb_printf(&b, ",\"ac\":%d", ARM_BONUS(o));
            jb_put(&b, "}");
        }
    jb_put(&b, "]");

    /* conduct and deeds */
    for (i = LOW_PM; i < NUMMONS; i++)
        kills += mvitals[i].died;
    c = num_genocides();
    jb_printf(&b, ",\"conduct\":{\"food\":%ld,\"unvegan\":%ld,"
                  "\"unvegetarian\":%ld,\"gnostic\":%ld,\"weaphit\":%ld,"
                  "\"killer\":%ld,\"literate\":%ld,\"genocide\":%ld,"
                  "\"polypiles\":%ld,\"polyselfs\":%ld,\"wishes\":%ld,"
                  "\"wisharti\":%ld}",
              u.uconduct.food, u.uconduct.unvegan, u.uconduct.unvegetarian,
              u.uconduct.gnostic, u.uconduct.weaphit, u.uconduct.killer,
              u.uconduct.literate, c, u.uconduct.polypiles,
              u.uconduct.polyselfs, u.uconduct.wishes, u.uconduct.wisharti);
    jb_printf(&b, ",\"kills\":%ld,\"deeds\":[", kills);
    n = 0;
#define DEED(is, name) \
    if (is)            \
    jb_printf(&b, "%s\"%s\"", n++ ? "," : "", name)
    DEED(u.uachieve.finish_sokoban, "sokoban");
    DEED(u.uachieve.mines_luckstone, "mines");
    DEED(u.uachieve.killed_medusa, "medusa");
    DEED(u.uachieve.bell, "bell");
    DEED(u.uachieve.enter_gehennom, "gehennom");
    DEED(u.uachieve.menorah, "candelabrum");
    DEED(u.uachieve.book, "book");
    DEED(u.uachieve.amulet, "amulet");
#undef DEED
    jb_put(&b, "]}");
    return b.p;
}

/* LEVELS: the level the hero is on and those remembered */
char *
wh_levels_json()
{
    struct jb b;
    d_level lev;
    int i, n = 0;

    memset(&b, 0, sizeof b);
    jb_put(&b, "{\"levels\":[");
    for (i = 1; i <= maxledgerno(); i++) {
        boolean here;

        lev.dnum = ledger_to_dnum((xchar) i);
        lev.dlevel = ledger_to_dlev((xchar) i);
        here = on_level(&lev, &u.uz);
        if (!here && !level_remembered(i))
            continue;
        jb_put(&b, n++ ? ",{" : "{");
        json_level_id(&b, &lev);
        jb_printf(&b, ",\"here\":%s}", here ? "true" : "false");
    }
    jb_put(&b, "]}");
    return b.p;
}

static boolean
read_all(fd, buf, len)
int fd;
genericptr_t buf;
unsigned len;
{
    return ((unsigned) read(fd, buf, len) == len) ? TRUE : FALSE;
}

/* The start of a level file, in the order of savelev0(), into the globals.
   Read plainly: this port does not compress level files, and unlike
   mread() a short file is an answer here, not a panic. */
static boolean
read_level_map(fd, ledger)
int fd, ledger;
{
#if defined(RLECOMP) || defined(ZEROCOMP) || defined(TOS)
    nhUse(fd);
    nhUse(ledger);
    return FALSE;
#else
    int hpid, nobones;
    xchar dlvl;
    struct cemetery c;
    long when;

    if (!read_all(fd, (genericptr_t) &hpid, sizeof hpid)
        || !read_all(fd, (genericptr_t) &dlvl, sizeof dlvl)
        || dlvl != ledger
        || !read_all(fd, (genericptr_t) &nobones, sizeof nobones))
        return FALSE;
    if (!nobones)
        do {
            if (!read_all(fd, (genericptr_t) &c, sizeof c))
                return FALSE;
        } while (c.next);
    return (read_all(fd, (genericptr_t) levl, sizeof levl)
            && read_all(fd, (genericptr_t) lastseentyp, sizeof lastseentyp)
            && read_all(fd, (genericptr_t) &when, sizeof when)
            && read_all(fd, (genericptr_t) &upstair, sizeof upstair)
            && read_all(fd, (genericptr_t) &dnstair, sizeof dnstair)
            && read_all(fd, (genericptr_t) &upladder, sizeof upladder)
            && read_all(fd, (genericptr_t) &dnladder, sizeof dnladder)
            && read_all(fd, (genericptr_t) &sstairs, sizeof sstairs))
               ? TRUE : FALSE;
#endif
}

/* LEVEL_MAP: what the hero remembers of another level */
char *
wh_level_map_json(json)
const char *json;
{
    struct jb b;
    d_level lev;
    extern int n_dgns; /* dungeon.c */
    int fd, x, y, n = 0, ledger = 0;
    int dnum = json ? (int) json_int(json, "dnum", -1L) : -1;
    int dlev = json ? (int) json_int(json, "dlevel", -1L) : -1;
    boolean ok = FALSE;

    memset(&b, 0, sizeof b);
    if (dnum < 0 || dnum >= n_dgns || dlev < 1
        || dlev > dungeons[dnum].num_dunlevs) {
        jb_printf(&b, "{\"dnum\":%d,\"dlevel\":%d,\"ok\":false}", dnum, dlev);
        return b.p;
    }
    lev.dnum = (xchar) dnum, lev.dlevel = (xchar) dlev;
    ledger = (int) ledger_no(&lev);
    jb_put(&b, "{");
    json_level_id(&b, &lev);
    if (!on_level(&lev, &u.uz) && level_remembered(ledger)
        && (fd = open_levelfile(ledger, (char *) 0)) >= 0) {
        /* the helpers below read the current level: lend them the other
           one, and put this one back */
        genericptr_t map = (genericptr_t) alloc((unsigned) sizeof levl);
        genericptr_t seen = (genericptr_t) alloc((unsigned) sizeof lastseentyp);
        stairway up = upstair, dn = dnstair, upl = upladder, dnl = dnladder,
                 ss = sstairs;

        (void) memcpy(map, (genericptr_t) levl, sizeof levl);
        (void) memcpy(seen, (genericptr_t) lastseentyp, sizeof lastseentyp);
        ok = read_level_map(fd, ledger);
        (void) nhclose(fd);
        if (ok) {
            jb_put(&b, ",\"cells\":[");
            for (y = 0; y < ROWNO; y++)
                for (x = 1; x < COLNO; x++) {
                    int glyph = levl[x][y].glyph, ch = ' ', color = 0;
                    unsigned special = 0;
                    char c[2];

                    if (glyph == cmap_to_glyph(S_stone)
                        || glyph < 0 || glyph >= NO_GLYPH)
                        continue;
                    (void) mapglyph(glyph, &ch, &color, &special, x, y, 0);
                    c[0] = (ch >= 32 && ch < 127) ? (char) ch : ' ';
                    c[1] = '\0';
                    jb_printf(&b, "%s[%d,%d,%d,", n++ ? "," : "", x, y, glyph);
                    jb_str(&b, c);
                    jb_put(&b, "]");
                }
            jb_put(&b, "],");
            json_features(&b);
            jb_put(&b, ",");
            json_stairs(&b, dnum);
        }
        (void) memcpy((genericptr_t) levl, map, sizeof levl);
        (void) memcpy((genericptr_t) lastseentyp, seen, sizeof lastseentyp);
        upstair = up, dnstair = dn, upladder = upl, dnladder = dnl;
        sstairs = ss;
        free(map);
        free(seen);
    }
    jb_printf(&b, ",\"ok\":%s}", ok ? "true" : "false");
    return b.p;
}

/* the hidden command bound to WH_ACTION_KEY */
int
dowhaction(VOID_ARGS)
{
    int res = 0, dx, dy, dz;
    char a[32];
    struct obj *o;

    if (!pending.valid)
        return 0;
    Strcpy(a, pending.a);
    dx = pending.dx, dy = pending.dy, dz = pending.dz;
    pending_key = pending.key;
    Strcpy(pending_ext, pending.ext);
    presel_from_pending();
    pending.valid = FALSE;
    wh_queue_keys("");

    /* the debug command line (whdebug.c) */
    if (is(a, "debug")) {
        char line[sizeof pending.line];

        Strcpy(line, pending.line);
        presel_clear();
        return wh_debug_run(line);
    }
    /* the pet avatars (whpet.c); takes no time */
    if (is(a, "pet")) {
        presel_clear();
        wh_pet_action(pending.line);
        return 0;
    }
    /* the skills panel's button (protocol/skills.md); takes no time */
    if (is(a, "enhance")) {
        int skill = (int) pending.cnt;

        presel_clear();
        wh_skill_advance(skill);
        return 0;
    }
    /* one step of auto-explore (whexplore.c) */
    if (is(a, "explore")) {
        presel_clear();
        return wh_explore_step(pending.xmode, pending.fresh, pending.items);
    }
    /* one step of the way to a square clicked */
    if (is(a, "travel")) {
        int k = (int) pending.cnt;

        presel_clear();
        return k == TV_STEP ? travel_step() : 0;
    }
    /* things done to the square underfoot or to oneself */
    if (is(a, "search"))
        res = dosearch();
    else if (is(a, "rest"))
        res = donull();
    else if (is(a, "look"))
        res = (dx || dy) ? 0 : dolook();
    else if (is(a, "up"))
        res = doup();
    else if (is(a, "down"))
        res = dodown();
    else if (is(a, "drink"))
        res = dodrink();
    else if (is(a, "dip"))
        res = dodip();
    else if (is(a, "sit"))
        res = dosit();
    else if (is(a, "offer"))
        res = dosacrifice();
    else if (is(a, "pray"))
        res = dopray();
    else if (is(a, "drop") || is(a, "dropring"))
        res = dodrop();
    else if (is(a, "engrave"))
        res = doengrave();
    else if (is(a, "dig")) {
        queue_dir(0, 0, 1);
        res = doapply();
    } else if (is(a, "pickup")) {
        /* part of the one stack chosen: the count the pick-up command
           itself takes ("5,") */
        long part = wh_presel_count();

        if (part > 0L && pre.nids == 1) {
            struct obj *o;

            for (o = level.objects[u.ux][u.uy]; o; o = o->nexthere)
                if (o->o_id == pre.ids[0])
                    break;
            if (o && part < o->quan) {
                /* dopickup() reads its count as parse() leaves it: one
                   less in multi, the command itself in save_cm */
                static char cm[2];
                char *old_cm = save_cm;

                cm[0] = cmd_from_func(dopickup);
                multi = (int) part - 1;
                save_cm = cm;
                res = dopickup();
                save_cm = old_cm;
                goto picked;
            }
        }
        res = dopickup();
 picked:
        ;
    }
    else if (is(a, "eat"))
        res = doeat();
    else if (is(a, "tin"))
        res = doapply();
    else if (is(a, "loot"))
        res = doloot();
    else if (is(a, "tip"))
        res = dotip();
    else if (is(a, "force"))
        res = doforce();
    else if (is(a, "monster"))
        res = domonability();
    else if (is(a, "twoweapon"))
        res = dotwoweapon(); /* starts or stops two-weapon combat */
    else if (is(a, "swap"))
        res = doswapweapon();
    else if (is(a, "attributes"))
    {
        wh_cmdfn f = cmd_func(0, "attributes");

        res = f ? (*f)() : 0;
    }
    else if (is(a, "cmd")) {
        /* an inventory item's action: the command runs with the item chosen */
        wh_cmdfn f = cmd_func(pending_key, pending_ext);

        if (f && f != dowhaction) {
            if (dx || dy || dz)
                queue_dir(dx, dy, dz);
            res = (*f)();
        }
    } else if (is(a, "namemon")) {
        if (dx || dy) {
            pre.pos = TRUE;
            pre.cc.x = u.ux + dx, pre.cc.y = u.uy + dy;
            do_mname();
        }
        res = 0;
    } else if (is(a, "farlook")) {
        /* 查看(;) on a map square: the game's own far-look, no cursor */
        coord cc;

        cc.x = u.ux + dx, cc.y = u.uy + dy;
        if (isok(cc.x, cc.y))
            (void) do_look(2, &cc);
        res = 0;
    } else if (is(a, "ride")) {
        queue_dir(dx, dy, 0);
        res = doride();
    } else if (is(a, "unsaddle")) {
        struct monst *mtmp = isok(u.ux + dx, u.uy + dy)
                                 ? m_at(u.ux + dx, u.uy + dy) : 0;
        int info = 0;
        boolean prev = FALSE;

        res = (mtmp && (dx || dy)) ? loot_mon(mtmp, &info, &prev) : 0;
    }
    else if (is(a, "name")) {
        for (o = level.objects[u.ux][u.uy]; o; o = o->nexthere)
            if (wh_presel_is(o))
                break;
        if (!o)
            for (o = invent; o; o = o->nobj)
                if (wh_presel_is(o))
                    break;
        if (o && objtyp_is_callable(o->otyp))
            docall(o);
        res = 0;
    }
    /* things done in a direction (self = no dx/dy) */
    else if (is(a, "unlock")) {
        queue_dir(dx, dy, 0);
        res = doapply();
    } else if (is(a, "untrap")) {
        queue_dir(dx, dy, 0);
        res = dountrap();
    } else if (is(a, "idtrap")) {
        queue_dir(dx, dy, 0);
        res = doidtrap();
    } else if (is(a, "chat")) {
        queue_dir(dx, dy, dz);
        res = dotalk();
    } else if (is(a, "pay")) {
        res = dopay();
    } else if (is(a, "kick")) {
        queue_dir(dx, dy, 0);
        res = dokick();
    } else if (is(a, "open")) {
        queue_dir(dx, dy, 0);
        res = doopen();
    } else if (is(a, "close")) {
        queue_dir(dx, dy, 0);
        res = doclose();
    } else if (is(a, "throw")) {
        queue_dir(dx, dy, dz);
        res = dothrow();
    } else if (is(a, "fire")) {
        queue_dir(dx, dy, dz);
        res = dofire();
    } else if (is(a, "zap")) {
        queue_dir(dx, dy, dz);
        res = dozap();
    } else if (is(a, "cast")) {
        queue_dir(dx, dy, dz);
        res = docast();
    } else if (is(a, "apply")) {
        queue_dir(dx, dy, dz);
        res = doapply();
    } else if (is(a, "attack") || is(a, "move")) {
        /* dx == dy == 0: nothing to attack or move to */
        res = 0;
    }

    wh_queue_keys("");
    presel_clear();
    return res;
}

/* ------------------------------------------------------------------------
 * OBJECTS (WebHack-Steam#189): what the hero knows of object types
 *
 * Potions, scrolls, rings, wands, amulets, spellbooks and some armor have
 * looks that are shuffled every game (o_init.c), and the tiles follow the
 * looks (shuffle_tiles()). The interface draws tiles from a fixed table, so
 * it needs each type's look for this game; and the symbol legend must not
 * name a type the hero has not identified. For every type with a
 * description: [otyp, look (oc_descr_idx), name known, shared, "name the
 * hero gives it"]: "shared" when its looks do not tell it from other types
 * (obj_shuffle_range(): looks shuffled each game, or one look for several
 * types like the gems of a colour); the name is xname() of one such object
 * seen up close
 * ("ruby potion", "potion called foo", "potion of healing"). Sent when any
 * of it changed: a discovery, a type named with #call, the language.
 * ------------------------------------------------------------------------ */

static boolean objects_sent = FALSE;
static unsigned long objects_hash = 0UL;

static unsigned long
objects_state_hash()
{
    unsigned long h = 2166136261UL;
    const char *s;
    int i;

#define WH_FNV(v) (h = ((h ^ (unsigned long) (v)) * 16777619UL) & 0xffffffffUL)
    WH_FNV(nhi18n_language);
    for (i = 0; i < NUM_OBJECTS; i++) {
        if (!OBJ_DESCR(objects[i]))
            continue;
        WH_FNV(objects[i].oc_descr_idx);
        WH_FNV(objects[i].oc_name_known);
        for (s = objects[i].oc_uname; s && *s; s++)
            WH_FNV((unsigned char) *s);
        WH_FNV(0x100);
    }
#undef WH_FNV
    return h;
}

char *
wh_objects_json_if_changed()
{
    struct jb b;
    struct obj otmp;
    unsigned long h = objects_state_hash();
    int i, lo, hi;
    boolean first = TRUE;

    if (objects_sent && h == objects_hash)
        return 0;
    objects_sent = TRUE;
    objects_hash = h;

    memset(&b, 0, sizeof b);
    jb_put(&b, "{\"t\":[");
    for (i = 0; i < NUM_OBJECTS; i++) {
        if (!OBJ_DESCR(objects[i]) || !OBJ_NAME(objects[i]))
            continue;
        otmp = zeroobj;
        otmp.otyp = i;
        otmp.oclass = objects[i].oc_class;
        otmp.quan = 1L;
        otmp.dknown = 1;
        obj_shuffle_range(i, &lo, &hi);
        jb_printf(&b, "%s[%d,%d,%d,%d,", first ? "" : ",", i,
                  (int) objects[i].oc_descr_idx,
                  objects[i].oc_name_known ? 1 : 0, lo < hi ? 1 : 0);
        jb_str(&b, xname(&otmp));
        jb_put(&b, "]");
        first = FALSE;
    }
    jb_put(&b, "]}");
    return b.p;
}

/* ------------------------------------------------------------------------
 * NAMES (WebHack-Steam#196): the names the game itself shows, in its
 * current language, so the symbol codex (符号图鉴) uses the same words as the
 * game's messages. Sent once per language:
 *   o  [otyp, name of the type once identified]  (xname() of one such object)
 *   m  [monster index, PM_DISPLAY_NAME()]
 *   c  [cmap index, defsyms[].explanation]       (far-look of terrain/traps)
 *   mc [monster class, its letter, def_monsyms[].explain]  ('/' on it)
 *   oc [object class, its symbol, def_oc_syms[].explain]   ('/' on it)
 * Nothing here depends on what the hero knows: the codex lists every type.
 * ------------------------------------------------------------------------ */

static int names_lang = -1;

/* The name of object type i as the game shows it once it is identified. */
static const char *
wh_type_name(i)
int i;
{
    struct obj otmp;
    struct objclass *oc = &objects[i];
    boolean nk = oc->oc_name_known;
    char *un = oc->oc_uname;
    const char *res;

    /* types whose xname() needs a monster or a fruit, and the strange
       object ("glorkum"): the type's own name */
    if (i == STRANGE_OBJECT || i == CORPSE || i == STATUE || i == FIGURINE
        || i == EGG || i == TIN || i == SLIME_MOLD)
        return nhi18n_objname(i) ? nhi18n_objname(i) : _(OBJ_NAME(*oc));
    otmp = zeroobj;
    otmp.otyp = i;
    otmp.oclass = oc->oc_class;
    otmp.quan = 1L;
    otmp.dknown = 1;
    otmp.known = 1;
    otmp.corpsenm = NON_PM;
    otmp.owt = oc->oc_weight;
    oc->oc_name_known = 1;
    oc->oc_uname = (char *) 0;
    res = xname(&otmp);
    oc->oc_name_known = nk;
    oc->oc_uname = un;
    return res;
}

char *
wh_names_json_if_changed()
{
    struct jb b;
    int i;
    boolean first;
    char sym[2];

    if (names_lang == (int) nhi18n_language)
        return 0;
    names_lang = (int) nhi18n_language;
    sym[1] = '\0';

    memset(&b, 0, sizeof b);
    jb_put(&b, "{\"o\":[");
    first = TRUE;
    for (i = 0; i < NUM_OBJECTS; i++) {
        if (!OBJ_NAME(objects[i]))
            continue;
        jb_printf(&b, "%s[%d,", first ? "" : ",", i);
        jb_str(&b, wh_type_name(i));
        jb_put(&b, "]");
        first = FALSE;
    }
    jb_put(&b, "],\"m\":[");
    for (i = LOW_PM; i < NUMMONS; i++) {
        jb_printf(&b, "%s[%d,", i == LOW_PM ? "" : ",", i);
        jb_str(&b, PM_DISPLAY_NAME(i));
        jb_put(&b, "]");
    }
    jb_put(&b, "],\"c\":[");
    first = TRUE;
    for (i = 0; i < MAXPCHARS; i++) {
        if (!defsyms[i].explanation || !*defsyms[i].explanation)
            continue;
        jb_printf(&b, "%s[%d,", first ? "" : ",", i);
        jb_str(&b, _(defsyms[i].explanation));
        jb_put(&b, "]");
        first = FALSE;
    }
    jb_put(&b, "],\"mc\":[");
    first = TRUE;
    for (i = 1; i < MAXMCLASSES; i++) {
        if (!def_monsyms[i].explain || !*def_monsyms[i].explain)
            continue;
        sym[0] = def_monsyms[i].sym;
        jb_printf(&b, "%s[%d,", first ? "" : ",", i);
        jb_str(&b, sym);
        jb_put(&b, ",");
        jb_str(&b, _(def_monsyms[i].explain));
        jb_put(&b, "]");
        first = FALSE;
    }
    jb_put(&b, "],\"oc\":[");
    first = TRUE;
    for (i = 1; i < MAXOCLASSES; i++) {
        if (!def_oc_syms[i].explain || !*def_oc_syms[i].explain)
            continue;
        sym[0] = def_oc_syms[i].sym;
        jb_printf(&b, "%s[%d,", first ? "" : ",", i);
        jb_str(&b, sym);
        jb_put(&b, ",");
        jb_str(&b, _(def_oc_syms[i].explain));
        jb_put(&b, "]");
        first = FALSE;
    }
    jb_put(&b, "]}");
    return b.p;
}
