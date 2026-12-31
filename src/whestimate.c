/* WebHack damage estimate (collvey/webhack-engine#62).
 *
 * Before an attack is made, the client may ask what it would do: the chance
 * to hit and the least and most damage of one blow. Three kinds of attack:
 *
 *   melee   the wielded weapon (or bare hands; both weapons when fighting
 *           with two) against an adjacent monster
 *   fire    what is in the quiver, with the launcher in hand if it fits
 *   throw   one carried object, named by its inventory letter
 *
 * The answer has one shape for every kind (chance, damage, shots, notes,
 * effects, or the reason it cannot be made), so spells and wands can be
 * added later as further kinds without changing it.
 *
 * WHERE THE NUMBERS COME FROM
 *
 * The chance to hit is the number the attack itself rolls against, from the
 * same functions: find_roll_to_hit() for melee, thit_base()/thit_weapon()
 * (dothrow.c, through wh_thit_number()) for thrown and fired objects. While
 * wh_estimating is set these change nothing and roll nothing. The size of a
 * volley and the range are wh_volley_limit() and wh_throw_range(), the code
 * throw_obj() and throwit() run.
 *
 * The damage of a blow that lands is hmon_hitmon()'s arithmetic, repeated
 * here in blow_damage() without anything else that function does (messages,
 * waking, skill training, breaking things, killing). It calls the game's
 * own dmgval(), special_dmgval(), spec_dbon(), dbon() and
 * weapon_dam_bonus(). To get a range from it the game's dice are not
 * rolled: rnd.c hands out the lowest value of every roll, then the highest,
 * then values from a generator of our own for the mean (wh_rng_probe). The
 * game's random number generator is never touched.
 *
 * WHAT THE HERO KNOWS
 *
 * - The target must be a monster the hero senses as a monster where it is
 *   (not remembered, not disguised, not hidden). Its armor class and state
 *   (asleep, paralysed, fleeing) are then used as they are: the chance to
 *   hit a visible monster is the point of asking.
 * - An enchantment the hero has not learned counts as +0 and a blessing or
 *   curse the hero has not learned as uncursed, for the weapon, the missile
 *   and the launcher; the answer is then marked "est" (an estimate).
 * - "est" is also set when the blow has parts this file does not work out:
 *   an artifact's special attack, jousting, a boomerang's flight, a hero who
 *   is confused, stunned, blind, hallucinating or fumbling and may throw in
 *   another direction.
 * - Accuracy and damage from rings and the like are part of the hero's
 *   totals and are not separated out, whether identified or not.
 *
 * Not covered in this version: a polymorphed hero's attacks (reason
 * "polymorphed"), kicking, applied polearms, spells, wands.
 */
#include "hack.h"
#include "whestimate.h"
#include "whtutorial.h"
#include <stdarg.h>

int wh_estimating = 0;
int wh_rng_probe = 0;

/* our own generator for the mean: xorshift32, seeded the same for every
   query so that the same question gets the same answer */
static unsigned long probe_state = 2463534242UL;

int
wh_probe_roll(x)
int x;
{
    if (x <= 1)
        return 0;
    if (wh_rng_probe == 1)
        return 0;
    if (wh_rng_probe == 2)
        return x - 1;
    probe_state ^= (probe_state << 13) & 0xFFFFFFFFUL;
    probe_state ^= probe_state >> 17;
    probe_state ^= (probe_state << 5) & 0xFFFFFFFFUL;
    probe_state &= 0xFFFFFFFFUL;
    return (int) (probe_state % (unsigned long) x);
}

/* --- a growing string ------------------------------------------------------- */

struct ebuf {
    char *p;
    size_t len, cap;
};

static void
eb_put(b, s)
struct ebuf *b;
const char *s;
{
    size_t n = strlen(s);

    if (b->len + n + 1 > b->cap) {
        b->cap = (b->len + n + 1) * 2 + 64;
        b->p = (char *) realloc(b->p, b->cap);
    }
    memcpy(b->p + b->len, s, n + 1);
    b->len += n;
}

static void
eb_printf(struct ebuf *b, const char *fmt, ...)
{
    char tmp[256];
    va_list ap;

    va_start(ap, fmt);
    vsnprintf(tmp, sizeof tmp, fmt, ap);
    va_end(ap);
    eb_put(b, tmp);
}

static const char *
q_find(json, key)
const char *json, *key;
{
    char pat[48];
    const char *p;

    Sprintf(pat, "\"%s\":", key);
    p = strstr(json, pat);
    if (!p)
        return (const char *) 0;
    p += strlen(pat);
    while (*p == ' ')
        p++;
    return p;
}

static long
q_int(json, key, dflt)
const char *json, *key;
long dflt;
{
    const char *p = q_find(json, key);

    if (!p || (*p != '-' && !digit(*p)))
        return dflt;
    return strtol(p, (char **) 0, 10);
}

static void
q_str(json, key, out, outsz)
const char *json, *key;
char *out;
int outsz;
{
    const char *p = q_find(json, key);
    int i = 0;

    if (p && *p == '"') {
        p++;
        while (*p && *p != '"' && i < outsz - 1)
            out[i++] = *p++;
    }
    out[i] = '\0';
}

/* --- what the hero knows ---------------------------------------------------- */

/* a monster the hero senses as a monster where it stands */
static struct monst *
target_at(x, y)
int x, y;
{
    struct monst *m;

    /* inside a monster: it is all there is to hit, and is where the hero is */
    if (u.uswallow && x == u.ux && y == u.uy)
        return u.ustuck;
    if (!isok(x, y) || (x == u.ux && y == u.uy))
        return (struct monst *) 0;
    m = m_at(x, y);
    if (!m || !canspotmon(m) || m->mundetected)
        return (struct monst *) 0;
    if (M_AP_TYPE(m) == M_AP_FURNITURE || M_AP_TYPE(m) == M_AP_OBJECT)
        return (struct monst *) 0;
    return m;
}

/* An object as the hero knows it: an enchantment not learned is +0, a
   blessing or curse not learned is uncursed. veil() puts that in place and
   says whether anything was hidden; unveil() puts the truth back. */
struct veil {
    struct obj *o;
    schar spe;
    Bitfield(blessed, 1);
    Bitfield(cursed, 1);
};

static boolean
veil(v, o)
struct veil *v;
struct obj *o;
{
    boolean hidden = FALSE;

    v->o = o;
    if (!o)
        return FALSE;
    v->spe = o->spe;
    v->blessed = o->blessed;
    v->cursed = o->cursed;
    if (!o->known && (o->oclass == WEAPON_CLASS || is_weptool(o))) {
        if (o->spe)
            hidden = TRUE;
        o->spe = 0;
    }
    if (!o->bknown) {
        if (o->blessed || o->cursed)
            hidden = TRUE;
        o->blessed = o->cursed = 0;
    }
    /* not learned at all counts as an estimate even when it happens to be +0 uncursed */
    if ((!o->known && (o->oclass == WEAPON_CLASS || is_weptool(o))) || !o->bknown)
        hidden = TRUE;
    return hidden;
}

static void
unveil(v)
struct veil *v;
{
    if (!v->o)
        return;
    v->o->spe = v->spe;
    v->o->blessed = v->blessed;
    v->o->cursed = v->cursed;
}

/* --- the damage of one blow -------------------------------------------------- */

#define PROJECTILE(obj) ((obj) && is_ammo(obj))

struct blow {
    boolean est;     /* a part of the blow is not worked out here */
    boolean poison;  /* a poisoned missile: more damage, or death one time in ten */
};

/*
 * hmon_hitmon()'s arithmetic for a blow that has landed, and nothing else
 * that function does. Every roll goes through rnd()/d() so that the probe
 * (wh_rng_probe) decides its value. `thrown' is HMON_MELEE or HMON_THROWN.
 */
static int
blow_damage(mon, obj, thrown, info)
struct monst *mon;
struct obj *obj;
int thrown;
struct blow *info;
{
    int tmp;
    struct permonst *mdat = mon->data;
    boolean get_dmg_bonus = TRUE, valid_weapon_attack = FALSE;
    boolean ispoisoned = FALSE;
    boolean hand_to_hand = (thrown == HMON_MELEE);
    long silverhit = 0L;

    if (!obj) { /* bare hands */
        if (mdat == &mons[PM_SHADE])
            tmp = 0;
        else if (martial_bonus())
            tmp = rnd(4);
        else
            tmp = rnd(2);
        valid_weapon_attack = (tmp > 1);
        tmp += special_dmgval(&youmonst, mon, (W_ARMG | W_RINGL | W_RINGR),
                              &silverhit);
    } else if (obj->oclass == WEAPON_CLASS || is_weptool(obj)
               || obj->oclass == GEM_CLASS) {
        if (is_launcher(obj)
            || (!thrown && (is_missile(obj) || is_ammo(obj)))
            || (!thrown && !u.usteed && is_pole(obj))
            || (is_ammo(obj) && (thrown != HMON_THROWN
                                 || !ammo_and_launcher(obj, uwep)))) {
            /* not used as it is meant to be: 1-2 points */
            if (mdat == &mons[PM_SHADE] && !shade_glare(obj))
                tmp = 0;
            else
                tmp = rnd(2);
            if (objects[obj->otyp].oc_material == SILVER
                && mon_hates_silver(mon))
                tmp += rnd((tmp) ? 20 : 10);
            if (!thrown && obj == uwep && obj->otyp == BOOMERANG)
                info->est = TRUE; /* may break and add a point */
        } else {
            tmp = dmgval(obj, mon);
            valid_weapon_attack = (tmp > 1);
            if (!valid_weapon_attack || mon == u.ustuck || u.twoweap
                || (hand_to_hand && obj->oartifact == ART_CLEAVER)) {
                ; /* no special bonuses */
            } else if (mon->mflee && Role_if(PM_ROGUE) && !Upolyd
                       && hand_to_hand) {
                tmp += rnd(u.ulevel); /* from behind */
            }
            if (obj->oartifact) {
                /* the artifact's extra damage; what else it may do
                   (beheading, draining, ...) is not worked out */
                tmp += spec_dbon(obj, mon, tmp);
                info->est = TRUE;
            }
            if (u.usteed && !thrown && tmp > 0
                && weapon_type(obj) == P_LANCE && mon != u.ustuck)
                info->est = TRUE; /* jousting */
            if (thrown == HMON_THROWN && (is_ammo(obj) || is_missile(obj))) {
                if (ammo_and_launcher(obj, uwep)) {
                    if (Role_if(PM_SAMURAI) && obj->otyp == YA
                        && uwep->otyp == YUMI)
                        tmp++;
                    else if (Race_if(PM_ELF) && obj->otyp == ELVEN_ARROW
                             && uwep->otyp == ELVEN_BOW)
                        tmp++;
                }
                if (obj->opoisoned && is_poisonable(obj))
                    ispoisoned = TRUE;
            }
        }
    } else if (obj->oclass == POTION_CLASS) {
        /* the potion's own effect is not worked out */
        info->est = TRUE;
        tmp = (mdat == &mons[PM_SHADE]) ? 0 : 1;
    } else {
        if (mdat == &mons[PM_SHADE] && !shade_aware(obj)) {
            tmp = 0;
        } else {
            switch (obj->otyp) {
            case BOULDER:
            case HEAVY_IRON_BALL:
            case IRON_CHAIN:
                tmp = dmgval(obj, mon);
                break;
            case MIRROR:
                info->est = TRUE; /* may break: then no bonus */
                tmp = 1;
                break;
            case EXPENSIVE_CAMERA:
                info->est = TRUE;
                tmp = 0;
                get_dmg_bonus = FALSE;
                break;
            case CORPSE:
                if (obj->corpsenm >= LOW_PM
                    && touch_petrifies(&mons[obj->corpsenm]))
                    info->est = TRUE; /* turns to stone */
                tmp = (obj->corpsenm >= LOW_PM ? mons[obj->corpsenm].msize
                                               : 0) + 1;
                break;
            case EGG:
                tmp = 1;
                get_dmg_bonus = FALSE;
                break;
            case CLOVE_OF_GARLIC:
                tmp = 1;
                break;
            case CREAM_PIE:
            case BLINDING_VENOM:
                tmp = 0;
                get_dmg_bonus = FALSE;
                break;
            case ACID_VENOM:
                tmp = resists_acid(mon) ? 0 : dmgval(obj, mon);
                get_dmg_bonus = FALSE;
                break;
            default:
                /* by weight, but not much */
                tmp = obj->owt / 100;
                if (is_wet_towel(obj))
                    tmp += obj->spe;
                if (tmp < 1)
                    tmp = 1;
                else
                    tmp = rnd(tmp);
                if (tmp > 6)
                    tmp = 6;
                if (objects[obj->otyp].oc_material == SILVER
                    && mon_hates_silver(mon))
                    tmp += rnd(20);
            }
        }
    }

    if (get_dmg_bonus && tmp > 0) {
        tmp += u.udaminc;
        /* a launcher gives no strength bonus */
        if (thrown != HMON_THROWN || !obj || !uwep
            || !ammo_and_launcher(obj, uwep))
            tmp += dbon();
    }
    if (valid_weapon_attack) {
        struct obj *wep = PROJECTILE(obj) ? uwep : obj;

        tmp += weapon_dam_bonus(wep);
    }
    if (ispoisoned) {
        info->poison = TRUE;
        /* nine times in ten 1d6 more; one time in ten it kills, which is
           reported as an effect and not as damage */
        if (!resists_poison(mon))
            tmp += rnd(6);
    }
    if (tmp < 1)
        tmp = (get_dmg_bonus && mon->data != &mons[PM_SHADE]) ? 1 : 0;
    return tmp;
}

struct range {
    int lo, hi, mean10; /* mean10: ten times the mean */
};

#define SAMPLES 400

/* least, most and mean damage of a blow: every roll lowest, every roll
   highest, then SAMPLES blows with our own dice (which also catch the rare
   case where the extremes of the rolls are not the extremes of the sum) */
static void
blow_range(mon, obj, thrown, info, r)
struct monst *mon;
struct obj *obj;
int thrown;
struct blow *info;
struct range *r;
{
    int i, v, saved = wh_rng_probe;
    long sum = 0L;

    wh_rng_probe = 1;
    r->lo = r->hi = blow_damage(mon, obj, thrown, info);
    wh_rng_probe = 2;
    v = blow_damage(mon, obj, thrown, info);
    if (v < r->lo)
        r->lo = v;
    if (v > r->hi)
        r->hi = v;
    wh_rng_probe = 3;
    probe_state = 2463534242UL;
    for (i = 0; i < SAMPLES; i++) {
        v = blow_damage(mon, obj, thrown, info);
        if (v < r->lo)
            r->lo = v;
        if (v > r->hi)
            r->hi = v;
        sum += v;
    }
    r->mean10 = (int) ((sum * 10L + SAMPLES / 2) / SAMPLES);
    wh_rng_probe = saved;
}

/* --- the answers --------------------------------------------------------------- */

static int
pct(num, den)
int num, den;
{
    if (num < 0)
        num = 0;
    if (num > den)
        num = den;
    return (num * 100 + den / 2) / den;
}

static void
put_fail(b, why)
struct ebuf *b;
const char *why;
{
    eb_printf(b, ",\"ok\":false,\"why\":\"%s\"", why);
}

static void
put_blow(b, hand, o, hit, r)
struct ebuf *b;
const char *hand;
struct obj *o;
int hit;
struct range *r;
{
    eb_printf(b, "{\"hand\":\"%s\",\"inv\":", hand);
    if (o && o->invlet)
        eb_printf(b, "\"%c\"", o->invlet);
    else
        eb_put(b, "null");
    eb_printf(b, ",\"hit\":%d,\"dmin\":%d,\"dmax\":%d,\"davg\":%d}",
              hit, r->lo, r->hi, r->mean10);
}

static void
estimate_melee(b, x, y)
struct ebuf *b;
int x, y;
{
    struct monst *mon = target_at(x, y);
    struct veil v1, v2;
    struct blow info;
    struct range r1, r2;
    int tmp, hit1, hit2 = 0, attknum = 0, pen = 0;
    boolean two = FALSE, est = FALSE;

    if (!mon) {
        put_fail(b, "noTarget");
        return;
    }
    if (Upolyd) {
        put_fail(b, "polymorphed");
        return;
    }
    if (distmin(u.ux, u.uy, x, y) > 1 && !(u.uswallow && mon == u.ustuck)) {
        put_fail(b, "notAdjacent");
        return;
    }
    memset(&info, 0, sizeof info);
    if (veil(&v1, uwep))
        est = TRUE;
    two = (u.twoweap && uswapwep) ? TRUE : FALSE;
    if (veil(&v2, two ? uswapwep : (struct obj *) 0))
        est = TRUE;

    wh_estimating++;
    /* hitum(): mhit = (tmp > rnd(20) || u.uswallow) */
    tmp = find_roll_to_hit(mon, AT_WEAP, uwep, &attknum, &pen);
    hit1 = u.uswallow ? 100 : pct(tmp - 1, 20);
    blow_range(mon, uwep, HMON_MELEE, &info, &r1);
    if (two) {
        tmp = find_roll_to_hit(mon, AT_WEAP, uswapwep, &attknum, &pen);
        hit2 = u.uswallow ? 100 : pct(tmp - 1, 20);
        blow_range(mon, uswapwep, HMON_MELEE, &info, &r2);
    }
    wh_estimating--;
    unveil(&v2);
    unveil(&v1);

    eb_printf(b, ",\"ok\":true,\"hit\":%d,\"dmin\":%d,\"dmax\":%d,\"davg\":%d,"
                 "\"est\":%s,\"attacks\":[",
              hit1, r1.lo, r1.hi, r1.mean10,
              (est || info.est) ? "true" : "false");
    put_blow(b, "main", uwep, hit1, &r1);
    if (two) {
        eb_put(b, ",");
        put_blow(b, "off", uswapwep, hit2, &r2);
    }
    eb_put(b, "],\"notes\":[");
    /* the tutorial's first fight goes hit, hit, miss, kill whatever the dice
       would say (whtutorial.c): the numbers are those of an ordinary fight */
    if (wh_tutorial_foe(mon))
        eb_put(b, mon->mpeaceful ? "\"scripted\",\"peaceful\"" : "\"scripted\"");
    else if (mon->mpeaceful)
        eb_put(b, "\"peaceful\"");
    eb_put(b, "],\"effects\":[]");
}

/* A thrown or fired object, at a monster in a straight line. */
static void
estimate_ranged(b, x, y, obj, fire)
struct ebuf *b;
int x, y;
struct obj *obj;
boolean fire;
{
    struct monst *mon = target_at(x, y), *between;
    struct veil vo, vl;
    struct blow info;
    struct range r;
    int dx, dy, adx, ady, dist, range, urange, i, cx, cy;
    int tmp = 0, how, hit, limit, most;
    unsigned stack_wt;
    boolean slips, volley, slow, est = FALSE, impaired, launcher, notes = FALSE;

    if (!obj) {
        put_fail(b, fire ? "noAmmo" : "noItem");
        return;
    }
    if (!mon) {
        put_fail(b, "noTarget");
        return;
    }
    if (u.uswallow) {
        put_fail(b, "engulfed");
        return;
    }
    dx = x - u.ux, dy = y - u.uy;
    adx = abs(dx), ady = abs(dy);
    if (!(dx == 0 || dy == 0 || adx == ady)) {
        put_fail(b, "notInLine");
        return;
    }
    dist = max(adx, ady);
    /* one of the stack is thrown (throw_obj() splits it off): its weight
       decides the range and, for things that are not weapons, the damage */
    stack_wt = obj->owt;
    if (obj->quan > 1L)
        obj->owt = (unsigned) (stack_wt / (unsigned) obj->quan);
    range = wh_throw_range(obj, (boolean) (obj == uwep && obj->otyp == AKLYS),
                           &urange);
    if (dist > range) {
        obj->owt = stack_wt;
        put_fail(b, "outOfRange");
        eb_printf(b, ",\"range\":%d,\"dist\":%d", range, dist);
        return;
    }
    /* what the hero can see in the way stops the object before the target */
    for (i = 1; i < dist; i++) {
        cx = u.ux + sgn(dx) * i, cy = u.uy + sgn(dy) * i;
        if (!isok(cx, cy) || IS_ROCK(levl[cx][cy].typ) || closed_door(cx, cy)) {
            obj->owt = stack_wt;
            put_fail(b, "blocked");
            return;
        }
        between = target_at(cx, cy);
        if (between) {
            obj->owt = stack_wt;
            put_fail(b, "blocked");
            return;
        }
    }

    memset(&info, 0, sizeof info);
    launcher = (is_ammo(obj) && ammo_and_launcher(obj, uwep)) ? TRUE : FALSE;
    if (veil(&vo, obj))
        est = TRUE;
    if (veil(&vl, launcher ? uwep : (struct obj *) 0))
        est = TRUE;
    wh_estimating++;
    how = wh_thit_number(mon, obj, &tmp);
    if (how == 1)
        hit = pct(tmp, 20); /* thitmonst(): tmp >= rnd(20) */
    else if (how == 2)
        hit = pct(ACURR(A_DEX) - 1, 25); /* ACURR(A_DEX) > rnd(25) */
    else
        hit = 0;
    if (how)
        blow_range(mon, obj, HMON_THROWN, &info, &r);
    limit = wh_volley_limit(obj, &volley, &slow);
    wh_estimating--;
    /* throwit(): a missile that is cursed (as far as the hero knows) or greased slips one time in
       seven and flies in any of nine directions, the one meant among them */
    slips = (obj->greased || (obj->cursed && (launcher || throwing_weapon(obj)))) ? TRUE : FALSE;
    if (slips)
        hit = (hit * 55 + 31) / 63;
    unveil(&vl);
    unveil(&vo);
    obj->owt = stack_wt;

    if (!how) {
        put_fail(b, "noAttack");
        return;
    }
    impaired = (Confusion || Stunned || Blind || Hallucination || Fumbling)
                   ? TRUE : FALSE;
    if (impaired || obj->otyp == BOOMERANG || how == 2)
        est = TRUE;
    most = volley ? limit : 1;
    if ((long) most > obj->quan)
        most = (int) obj->quan;

    eb_printf(b, ",\"ok\":true,\"inv\":\"%c\",\"hit\":%d,\"dmin\":%d,\"dmax\":%d,"
                 "\"davg\":%d,\"est\":%s,\"shots\":[1,%d],\"range\":%d,"
                 "\"dist\":%d,\"launcher\":%s,\"attacks\":[",
              obj->invlet ? obj->invlet : '?', hit, r.lo, r.hi, r.mean10,
              (est || info.est) ? "true" : "false", most, range, dist,
              launcher ? "true" : "false");
    put_blow(b, fire ? "fire" : "throw", obj, hit, &r);
    eb_put(b, "],\"notes\":[");
#define NOTE(s) (eb_put(b, notes ? ",\"" s "\"" : "\"" s "\""), notes = TRUE)
    if (is_ammo(obj) && !launcher)
        NOTE("noLauncher");
    if (slips)
        NOTE("slips");
    if (impaired)
        NOTE("impaired");
    if (mon->mpeaceful)
        NOTE("peaceful");
#undef NOTE
    eb_put(b, "],\"effects\":[");
    if (info.poison)
        eb_put(b, "\"poison\"");
    eb_put(b, "]");
}

#ifdef WH_NATIVE_TEST
/* --- test hooks (native test build only) ---------------------------------------
 * {"q":"estimate","setup":1,...} arranges a fight; {"q":"estimate","state":1}
 * returns checksums of the game's generator and of the hero, the pack and
 * the monsters; "sample":N on an ordinary query also makes the real attack
 * N times (the real dice, the real hmon()/thitmonst()) and reports what
 * happened, so a test can compare the estimate with the game itself.
 */
extern unsigned long NDECL(wh_rng_checksum);

static unsigned long
fnv(h, p, n)
unsigned long h;
const void *p;
size_t n;
{
    const unsigned char *c = (const unsigned char *) p;

    while (n--)
        h = ((h ^ *c++) * 16777619UL) & 0xFFFFFFFFUL;
    return h;
}

static unsigned long
state_checksum()
{
    unsigned long h = 2166136261UL;
    struct obj *o;
    struct monst *m;

    h = fnv(h, &u, sizeof u);
    h = fnv(h, &context, sizeof context);
    for (o = invent; o; o = o->nobj)
        h = fnv(h, o, sizeof *o);
    for (m = fmon; m; m = m->nmon)
        h = fnv(h, m, sizeof *m);
    return h;
}

static struct obj *
test_obj(json, key)
const char *json, *key;
{
    char buf[BUFSZ];
    struct obj *o;

    q_str(json, key, buf, (int) sizeof buf);
    if (!buf[0])
        return (struct obj *) 0;
    o = readobjnam(buf, (struct obj *) 0);
    if (!o || o == &zeroobj)
        return (struct obj *) 0;
    fully_identify_obj(o);
    o->opoisoned = 0; /* one missile in a hundred is made poisoned; not in a test */
    if (q_int(json, "unknown", 0L)) /* as found: nothing learned */
        o->known = o->bknown = 0;
    return o;
}

static void
test_setup(b, json)
struct ebuf *b;
const char *json;
{
    char name[BUFSZ];
    int dx = (int) q_int(json, "dx", 1L), dy = (int) q_int(json, "dy", 0L);
    int x, y, pm;
    struct monst *m;
    struct obj *o;
    boolean was_wizard = wizard;

    wizard = TRUE; /* wishes are taken as written */
    /* an open, lit floor over the rectangle from the hero to the target */
    for (x = min(u.ux, u.ux + dx); x <= max(u.ux, u.ux + dx); x++)
        for (y = min(u.uy, u.uy + dy); y <= max(u.uy, u.uy + dy); y++) {
            if (!isok(x, y))
                continue;
            levl[x][y].typ = ROOM;
            levl[x][y].lit = 1;
            unblock_point(x, y); /* vision: no longer a wall */
            if (!(x == u.ux && y == u.uy) && !q_int(json, "keep", 0L)
                && (m = m_at(x, y)) != 0)
                mongone(m);
        }
    for (m = fmon; m; m = m->nmon) /* nobody else joins in */
        if (!DEADMONSTER(m) && !q_int(json, "keep", 0L)
            && distmin(u.ux, u.uy, m->mx, m->my) < 12
            && !(m->mx == u.ux + dx && m->my == u.uy + dy))
            m->mcanmove = 0, m->mfrozen = 127;
    q_str(json, "mon", name, (int) sizeof name);
    pm = name[0] ? name_to_mon(name) : NON_PM;
    if (pm >= LOW_PM && isok(u.ux + dx, u.uy + dy)) {
        m = makemon(&mons[pm], u.ux + dx, u.uy + dy, NO_MM_FLAGS);
        if (m) {
            m->mpeaceful = 0;
            m->msleeping = q_int(json, "asleep", 0L) ? 1 : 0;
            m->mcanmove = 1, m->mfrozen = 0;
            if (q_int(json, "frozen", 0L))
                m->mcanmove = 0, m->mfrozen = 127;
            m->mflee = q_int(json, "flee", 0L) ? 1 : 0;
            m->mhp = m->mhpmax = 20000;
        }
    }
    if ((o = test_obj(json, "wield")) != 0) {
        o = addinv(o);
        setuwep(o);
    } else if (q_int(json, "barehanded", 0L)) {
        setuwep((struct obj *) 0);
    }
    if ((o = test_obj(json, "swap")) != 0) {
        o = addinv(o);
        setuswapwep(o);
    }
    u.twoweap = (q_int(json, "twoweap", 0L) && uwep && uswapwep) ? TRUE : FALSE;
    if ((o = test_obj(json, "quiver")) != 0) {
        o = addinv(o);
        setuqwep(o);
    }
    eb_put(b, ",\"setup\":true");
    if ((o = test_obj(json, "carry")) != 0) {
        o = addinv(o);
        eb_printf(b, ",\"inv\":\"%c\"", o->invlet);
    }
    if (q_int(json, "luck", -99L) != -99L)
        u.uluck = (schar) q_int(json, "luck", 0L);
    vision_full_recalc = 1;
    vision_recalc(0);
    docrt();
    wizard = was_wizard;
}

/* the real attack, n times, on a target that cannot die of it */
static void
test_sample(b, json, n)
struct ebuf *b;
const char *json;
int n;
{
    char kind[16], inv[8];
    int x = (int) q_int(json, "x", -1L), y = (int) q_int(json, "y", -1L);
    struct monst *mon = isok(x, y) ? m_at(x, y) : (struct monst *) 0, snap;
    struct obj *obj = (struct obj *) 0, *otmp;
    int i, hits = 0, lo = 0, hi = 0, dmg, tmp, dieroll, attknum, pen, shots_lo = 0, shots_hi = 0;
    long sum = 0L;
    boolean melee, volley, slow;

    q_str(json, "kind", kind, (int) sizeof kind);
    q_str(json, "inv", inv, (int) sizeof inv);
    melee = !strcmp(kind, "melee");
    if (!strcmp(kind, "fire"))
        obj = uquiver;
    else if (!melee)
        for (obj = invent; obj; obj = obj->nobj)
            if (obj->invlet == inv[0])
                break;
    if (!mon || (!melee && !obj)) {
        eb_put(b, ",\"sample\":0");
        return;
    }
    if (q_int(json, "off", 0L))
        obj = uswapwep;
    else if (melee)
        obj = uwep;
    u.dx = sgn(x - u.ux), u.dy = sgn(y - u.uy), u.dz = 0;
    for (i = 0; i < n; i++) {
        snap = *mon;
        mon->mhp = mon->mhpmax = 20000;
        if (melee) {
            attknum = 0;
            tmp = find_roll_to_hit(mon, AT_WEAP, obj, &attknum, &pen);
            dieroll = rnd(20);
            if (tmp > dieroll || u.uswallow)
                (void) hmon(mon, obj, HMON_MELEE, dieroll);
        } else {
            int limit = wh_volley_limit(obj, &volley, &slow), shots = 1;

            if (volley) { /* as throw_obj() rolls it */
                if (slow)
                    limit = rnd(limit);
                shots = rnd(limit);
            }
            if (!i || shots < shots_lo)
                shots_lo = shots;
            if (shots > shots_hi)
                shots_hi = shots;
            otmp = mksobj(obj->otyp, FALSE, FALSE);
            otmp->quan = 1L;
            otmp->spe = obj->spe;
            otmp->blessed = obj->blessed, otmp->cursed = obj->cursed;
            otmp->oeroded = obj->oeroded, otmp->oeroded2 = obj->oeroded2;
            otmp->opoisoned = 0;
            otmp->known = obj->known, otmp->bknown = obj->bknown;
            otmp->owt = weight(otmp);
            thrownobj = otmp;
            bhitpos.x = mon->mx, bhitpos.y = mon->my;
            /* throwit()'s slip, as it rolls it: then it hits only if it goes the way meant */
            if ((obj->cursed || obj->greased) && !rn2(7)
                && (ammo_and_launcher(obj, uwep) || obj->greased || throwing_weapon(obj))
                && (rn2(3) - 1 != u.dx || rn2(3) - 1 != u.dy))
                obfree(otmp, (struct obj *) 0);
            else if (!thitmonst(mon, otmp))
                obfree(otmp, (struct obj *) 0);
            thrownobj = (struct obj *) 0;
        }
        dmg = 20000 - mon->mhp;
        if (dmg > 0) {
            if (!hits || dmg < lo)
                lo = dmg;
            if (dmg > hi)
                hi = dmg;
            hits++;
            sum += dmg;
        }
        if (mon->mx != snap.mx || mon->my != snap.my) {
            remove_monster(mon->mx, mon->my);
            place_monster(mon, snap.mx, snap.my);
        }
        *mon = snap;
    }
    eb_printf(b, ",\"sample\":%d,\"shits\":%d,\"smin\":%d,\"smax\":%d,\"ssum\":%ld,"
                 "\"sshots\":[%d,%d]",
              n, hits, lo, hi, sum, shots_lo, shots_hi);
}
#endif /* WH_NATIVE_TEST */

/*
 * ESTIMATE: {"q":"estimate","kind":"melee"|"fire"|"throw","x":N,"y":N,
 *            "inv":"<letter>" (throw only)}
 * Answered while the engine waits for a command. Takes no time, prints
 * nothing, rolls none of the game's dice and changes nothing.
 */
char *
wh_estimate_json(json)
const char *json;
{
    struct ebuf b;
    char kind[16], inv[8];
    int x, y;
    struct obj *o = (struct obj *) 0;

    memset(&b, 0, sizeof b);
    kind[0] = inv[0] = '\0';
    x = json ? (int) q_int(json, "x", -1L) : -1;
    y = json ? (int) q_int(json, "y", -1L) : -1;
    if (json) {
        q_str(json, "kind", kind, (int) sizeof kind);
        q_str(json, "inv", inv, (int) sizeof inv);
    }
    eb_printf(&b, "{\"kind\":\"%s\",\"x\":%d,\"y\":%d,\"turn\":%ld", kind, x, y,
              moves);
    if (inv[0])
        eb_printf(&b, ",\"ask\":\"%c\"", inv[0]);

#ifdef WH_NATIVE_TEST
    if (json && q_int(json, "setup", 0L)) {
        test_setup(&b, json);
        eb_put(&b, "}");
        return b.p;
    }
    if (json && q_int(json, "state", 0L)) {
        eb_printf(&b, ",\"rng\":%lu,\"world\":%lu}", wh_rng_checksum(),
                  state_checksum());
        return b.p;
    }
#endif
    if (!strcmp(kind, "melee")) {
        estimate_melee(&b, x, y);
    } else if (!strcmp(kind, "fire")) {
        estimate_ranged(&b, x, y, uquiver, TRUE);
    } else if (!strcmp(kind, "throw")) {
        if (inv[0])
            for (o = invent; o; o = o->nobj)
                if (o->invlet == inv[0])
                    break;
        estimate_ranged(&b, x, y, o, FALSE);
    } else {
        put_fail(&b, "unknownKind");
    }
    /* The target's hit points, hurt or not: the client draws its health bar
       with what the attack can take. As MAP_FRAME's "mons", which leaves the
       unhurt out, not while the hero cannot tell what stands there. */
    {
        struct monst *m = target_at(x, y);

        if (m && !Hallucination && m->mhpmax > 0)
            eb_printf(&b, ",\"hp\":%d,\"max\":%d", m->mhp, m->mhpmax);
    }
#ifdef WH_NATIVE_TEST
    if (json && q_int(json, "sample", 0L) > 0)
        test_sample(&b, json, (int) q_int(json, "sample", 0L));
#endif
    eb_put(&b, "}");
    return b.p;
}
