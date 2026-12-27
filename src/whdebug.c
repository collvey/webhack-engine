/* WebHack debug command line.
 *
 * "#debug" asks for one line and runs it; an interface can send the same
 * line as an ACTION: {"a":"debug","cmd":"fullmap on"}. The commands change
 * the game directly (where the hero is, what the map shows, the hero's
 * numbers, the terrain, the monsters, the pack), so the first one in an
 * ordinary game asks whether to turn debug mode on: from then on the game is
 * a debug-mode game, exactly as one started with -D.
 *
 * Nothing here is saved by the engine. The interface keeps what should
 * survive a save (full map vision) with the save slot and sends the command
 * again after loading; wh_debug_state_json() tells it what is on.
 */
#include "hack.h"
#include "whdebug.h"

boolean wh_fullmap = FALSE;
boolean wh_debug_goto = FALSE;

/* win/headless/winheadless.c */
extern void FDECL(headless_debug_state, (const char *));

/* ------------------------------------------------------------------------
 * small helpers
 * ------------------------------------------------------------------------ */

#define WD_MAXTOK 16

static char *tok[WD_MAXTOK];
static int ntok;
static char linebuf[BUFSZ], restbuf[BUFSZ];

/* split linebuf into tok[]; restbuf keeps the text from token `from' on */
static void
split(line)
const char *line;
{
    char *p;

    (void) strncpy(linebuf, line, sizeof linebuf - 1);
    linebuf[sizeof linebuf - 1] = '\0';
    ntok = 0;
    for (p = linebuf; *p && ntok < WD_MAXTOK;) {
        while (*p == ' ' || *p == '\t')
            p++;
        if (!*p)
            break;
        tok[ntok++] = p;
        while (*p && *p != ' ' && *p != '\t')
            p++;
        if (*p)
            *p++ = '\0';
    }
}

/* the original text from the n-th token to the end of the line */
static const char *
rest_from(line, n)
const char *line;
int n;
{
    const char *p = line;
    int i;

    for (i = 0; i <= n; i++) {
        while (*p == ' ' || *p == '\t')
            p++;
        if (i == n)
            break;
        while (*p && *p != ' ' && *p != '\t')
            p++;
    }
    (void) strncpy(restbuf, p, sizeof restbuf - 1);
    restbuf[sizeof restbuf - 1] = '\0';
    /* trim the end */
    for (i = (int) strlen(restbuf); i > 0 && (restbuf[i - 1] == ' ' || restbuf[i - 1] == '\t'); i--)
        restbuf[i - 1] = '\0';
    return restbuf;
}

static boolean
is(a, b)
const char *a, *b;
{
    return a && !strcmpi(a, b);
}

static boolean
num(s, out)
const char *s;
long *out;
{
    char *end;
    long v;

    if (!s || !*s)
        return FALSE;
    v = strtol(s, &end, 10);
    if (*end)
        return FALSE;
    *out = v;
    return TRUE;
}

/* "x y", or "here" / "." for the hero's square; advances *i past what it read */
static boolean
pos_at(i, x, y)
int *i;
int *x, *y;
{
    long a, b;

    if (*i < ntok && (is(tok[*i], "here") || is(tok[*i], "."))) {
        *x = u.ux, *y = u.uy;
        (*i)++;
        return TRUE;
    }
    if (*i + 1 < ntok && num(tok[*i], &a) && num(tok[*i + 1], &b)
        && isok((int) a, (int) b)) {
        *x = (int) a, *y = (int) b;
        *i += 2;
        return TRUE;
    }
    return FALSE;
}

static int
onoff(s, cur)
const char *s;
boolean cur;
{
    if (!s)
        return !cur;
    if (is(s, "on") || is(s, "1") || is(s, "true"))
        return 1;
    if (is(s, "off") || is(s, "0") || is(s, "false"))
        return 0;
    return -1;
}

static void
report_state()
{
    char buf[96];

    Sprintf(buf, "{\"debug\":%s,\"fullmap\":%s}", wizard ? "true" : "false",
            wh_fullmap ? "true" : "false");
    headless_debug_state(buf);
}

/* ------------------------------------------------------------------------
 * full map vision
 * ------------------------------------------------------------------------ */

/* Show every square of the level as if the hero stood next to it in good
   light: terrain, traps, the top object, and the monster on it. Called
   each time the engine is about to wait for a command (cmd.c parse()). */
void
wh_fullmap_apply()
{
    register int x, y;
    struct monst *m;
    struct trap *t;

    if (!wh_fullmap || u.uswallow || Underwater)
        return;
    for (t = ftrap; t; t = t->ntrap)
        t->tseen = 1;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (x == u.ux && y == u.uy)
                continue;
            levl[x][y].seenv = SVALL;
            levl[x][y].waslit = 1;
            map_location(x, y, 1);
            if ((m = m_at(x, y)) != 0 && !DEADMONSTER(m))
                show_glyph(x, y, m->mtame ? pet_to_glyph(m, rn2_on_display_rng)
                                          : mon_to_glyph(m, rn2_on_display_rng));
        }
}

static void
set_fullmap(on)
boolean on;
{
    wh_fullmap = on;
    if (on) {
        wh_fullmap_apply();
    } else {
        /* what was shown stays remembered, as after magic mapping; the
           monsters out of sight go */
        docrt();
    }
    flush_screen(1);
    pline("Full map vision %s.", on ? "on" : "off");
}

/* ------------------------------------------------------------------------
 * the commands
 * ------------------------------------------------------------------------ */

static void
dbg_help()
{
    static const char *const lines[] = {
        "Debug commands (one per line; x y are map columns and rows, \"here\" is your square):",
        "",
        "  fullmap [on|off]                 show the whole level, always",
        "  map                              map the level once",
        "  light [on|off]                   light or darken the whole level",
        "  tp <x> <y>                       move to a square",
        "  level <name|depth>               go to a level: oracle, medusa, castle, valley, minetn,",
        "                                   soko1, Val-goal, astral ... or a depth number",
        "  level                            the level menu",
        "  level flag <noteleport|hardfloor|nommap|shortsighted> [on|off]",
        "  level info                       where the hero is; on the invocation level, the vibrating square",
        "  char level|hp|hpmax|pw|pwmax|str|int|wis|dex|con|cha|luck|align|gold|hunger|prayer|practice <n>",
        "  char poly <monster> | char unpoly",
        "  char intrinsic <name> [on|off]   telepathy, see_invisible, fast, fire_res, flying ...",
        "  char god [on|off]                cannot be hurt",
        "  heal                             full hit points and power, cures",
        "  mon add <monster> [n] [at <x> <y>] [tame|peaceful|hostile] [asleep]",
        "  mon kill <x> <y> | mon kill all | mon kill <monster>",
        "  mon set <x> <y> hp <n>|tame|peaceful|hostile|asleep|awake",
        "  mon list",
        "  item add <description>           as a wish: \"blessed +3 silver saber\"",
        "  item equip <description>         make it and wield or wear it",
        "  item del <letter>",
        "  item set <letter> enchant <n>|charges <n>|qty <n>|blessed|uncursed|cursed|proof|identified",
        "  identify                         identify the whole pack",
        "  terrain <x> <y> <type>           floor corridor stone wall door[:open|closed|locked|broken|none]",
        "                                   water moat lava ice fountain sink altar[:lawful|neutral|chaotic|own]",
        "                                   throne grave tree bars air cloud",
        "                                   sdoor scorr (a hidden door, a hidden passage)",
        "  trap <x> <y> <trap name|none>",
        "  help",
        (const char *) 0
    };
    winid win = create_nhwindow(NHW_TEXT);
    int i;

    for (i = 0; lines[i]; i++)
        putstr(win, 0, lines[i]);
    display_nhwindow(win, TRUE);
    destroy_nhwindow(win);
}

static void
dbg_light(on)
boolean on;
{
    register int x, y;

    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            levl[x][y].lit = on ? 1 : 0;
            if (on)
                levl[x][y].waslit = 1;
        }
    vision_full_recalc = 1;
    docrt();
    pline("The level is %s.", on ? "lit" : "dark");
}

static void
dbg_tp()
{
    int i = 1, x, y;

    if (!pos_at(&i, &x, &y)) {
        pline("Usage: tp <x> <y>");
        return;
    }
    if (!ACCESSIBLE(levl[x][y].typ) && !is_pool_or_lava(x, y)) {
        pline("<%d,%d> is solid.", x, y);
        return;
    }
    if (m_at(x, y)) {
        pline("A monster stands on <%d,%d>.", x, y);
        return;
    }
    u.utrap = 0;
    u.ustuck = 0;
    teleds(x, y, FALSE);
    vision_full_recalc = 1;
}

/* a level by the name its file has (oracle, minetn, Val-goal ...) */
static boolean
level_named(name, lev)
const char *name;
d_level *lev;
{
    s_level *sl;

    for (sl = sp_levchn; sl; sl = sl->next)
        if (!strcmpi(name, sl->proto)) {
            *lev = sl->dlevel;
            return TRUE;
        }
    return FALSE;
}

static void
dbg_level(line)
const char *line;
{
    d_level lev;
    long n;

    if (ntok == 1) {
        (void) level_tele();
        return;
    }
    if (is(tok[1], "info")) {
        s_level *sl = Is_special(&u.uz);

        pline("%s, level %d%s%s.", dungeons[u.uz.dnum].dname, depth(&u.uz),
              sl ? ", " : "", sl ? sl->proto : "");
        if (Invocation_lev(&u.uz))
            pline("The vibrating square is at <%d,%d>.", inv_pos.x, inv_pos.y);
        return;
    }
    if (is(tok[1], "flag")) {
        int v = -1;
        const char *f = ntok > 2 ? tok[2] : "";

        if (is(f, "noteleport")) {
            if ((v = onoff(ntok > 3 ? tok[3] : (char *) 0, level.flags.noteleport)) >= 0)
                level.flags.noteleport = v;
        } else if (is(f, "hardfloor")) {
            if ((v = onoff(ntok > 3 ? tok[3] : (char *) 0, level.flags.hardfloor)) >= 0)
                level.flags.hardfloor = v;
        } else if (is(f, "nommap")) {
            if ((v = onoff(ntok > 3 ? tok[3] : (char *) 0, level.flags.nommap)) >= 0)
                level.flags.nommap = v;
        } else if (is(f, "shortsighted")) {
            if ((v = onoff(ntok > 3 ? tok[3] : (char *) 0, level.flags.shortsighted)) >= 0)
                level.flags.shortsighted = v;
        } else {
            pline("Level flags: noteleport %d, hardfloor %d, nommap %d, shortsighted %d.",
                  level.flags.noteleport, level.flags.hardfloor,
                  level.flags.nommap, level.flags.shortsighted);
            return;
        }
        if (v < 0) {
            pline("Say \"on\" or \"off\" after the flag.");
            return;
        }
        pline("Level flag %s %s.", f, v ? "on" : "off");
        return;
    }
    if (num(tok[1], &n)) {
        if (n == 0 || n == depth(&u.uz)) {
            pline("You are there.");
            return;
        }
        /* a depth, as the level teleporter takes it: in the hero's own
           dungeon when it has that depth, else in the main dungeon */
        get_level(&lev, (int) n);
    } else if (!level_named(rest_from(line, 1), &lev)) {
        pline("No level is called \"%s\".", restbuf);
        return;
    }
    if (on_level(&lev, &u.uz)) {
        pline("You are there.");
        return;
    }
    if (In_endgame(&lev) && !In_endgame(&u.uz))
        u.uevent.udemigod = 1; /* as after the invocation */
    if (Inhell || lev.dnum == valley_level.dnum)
        u.uevent.gehennom_entered = 1; /* or the Valley is where one lands */
    u.utrap = 0;
    u.ustuck = 0;
    wh_debug_goto = TRUE;
    schedule_goto(&lev, FALSE, FALSE, 0, (char *) 0, (char *) 0);
}

static const struct {
    const char *name;
    int a;
} attrs[] = { { "str", A_STR }, { "int", A_INT }, { "wis", A_WIS },
              { "dex", A_DEX }, { "con", A_CON }, { "cha", A_CHA } };

static const struct {
    const char *name;
    int prop;
} intrinsics[] = {
    { "telepathy", TELEPAT }, { "see_invisible", SEE_INVIS },
    { "invisible", INVIS }, { "fast", FAST }, { "stealth", STEALTH },
    { "fire_res", FIRE_RES }, { "cold_res", COLD_RES },
    { "sleep_res", SLEEP_RES }, { "shock_res", SHOCK_RES },
    { "poison_res", POISON_RES }, { "disint_res", DISINT_RES },
    { "drain_res", DRAIN_RES }, { "sick_res", SICK_RES },
    { "antimagic", ANTIMAGIC }, { "reflection", REFLECTING },
    { "free_action", FREE_ACTION }, { "infravision", INFRAVISION },
    { "warning", WARNING }, { "searching", SEARCHING },
    { "teleportitis", TELEPORT }, { "teleport_control", TELEPORT_CONTROL },
    { "polymorph_control", POLYMORPH_CONTROL },
    { "regeneration", REGENERATION }, { "water_walking", WWALKING },
    { "swimming", SWIMMING }, { "magical_breathing", MAGICAL_BREATHING },
    { "flying", FLYING }, { "passes_walls", PASSES_WALLS },
};

static void
set_gold(n)
long n;
{
    struct obj *o, *next;
    long have = money_cnt(invent);

    if (n < 0)
        n = 0;
    if (n > have) {
        o = mksobj(GOLD_PIECE, FALSE, FALSE);
        o->quan = n - have;
        o->owt = weight(o);
        (void) addinv(o);
    } else if (n < have) {
        long drop = have - n;

        for (o = invent; o && drop > 0; o = next) {
            next = o->nobj;
            if (o->oclass != COIN_CLASS)
                continue;
            if (o->quan > drop) {
                o->quan -= drop;
                o->owt = weight(o);
                drop = 0;
            } else {
                drop -= o->quan;
                useupall(o);
            }
        }
    }
}

static void
dbg_char(line)
const char *line;
{
    const char *what = ntok > 1 ? tok[1] : "";
    long n = 0;
    boolean hasn = ntok > 2 && num(tok[2], &n);
    int i;

    if (is(what, "poly")) {
        int mndx = ntok > 2 ? name_to_mon(rest_from(line, 2)) : NON_PM;

        if (mndx < LOW_PM) {
            pline("No monster is called \"%s\".", ntok > 2 ? restbuf : "");
            return;
        }
        (void) polymon(mndx);
        return;
    }
    if (is(what, "unpoly")) {
        if (Upolyd)
            rehumanize();
        return;
    }
    if (is(what, "god")) {
        int v = onoff(ntok > 2 ? tok[2] : (char *) 0, u.uinvulnerable);

        if (v >= 0)
            u.uinvulnerable = v;
        pline("You %s be hurt.", u.uinvulnerable ? "cannot" : "can");
        return;
    }
    if (is(what, "intrinsic")) {
        const char *nm = ntok > 2 ? tok[2] : "";

        for (i = 0; i < SIZE(intrinsics); i++)
            if (is(nm, intrinsics[i].name)) {
                long *p = &u.uprops[intrinsics[i].prop].intrinsic;
                int v = onoff(ntok > 3 ? tok[3] : (char *) 0,
                              (*p & FROMOUTSIDE) != 0);

                if (v < 0)
                    break;
                if (v)
                    *p |= FROMOUTSIDE;
                else
                    *p &= ~INTRINSIC;
                pline("Intrinsic %s %s.", intrinsics[i].name, v ? "on" : "off");
                see_monsters();
                vision_full_recalc = 1;
                context.botl = 1;
                return;
            }
        {
            char buf[BUFSZ];

            Strcpy(buf, "Intrinsics:");
            for (i = 0; i < SIZE(intrinsics); i++) {
                if (strlen(buf) + strlen(intrinsics[i].name) + 2 >= sizeof buf)
                    break;
                Strcat(buf, " ");
                Strcat(buf, intrinsics[i].name);
            }
            pline("%s", buf);
        }
        return;
    }
    if (!hasn) {
        pline("Usage: char <level|hp|hpmax|pw|pwmax|str|int|wis|dex|con|cha|luck|align|gold|hunger|prayer|practice> <n>");
        return;
    }
    if (is(what, "level")) {
        if (n < 1)
            n = 1;
        if (n > MAXULEV)
            n = MAXULEV;
        while (u.ulevel < n)
            pluslvl(FALSE);
        while (u.ulevel > n && u.ulevel > 1)
            losexp((const char *) 0);
    } else if (is(what, "hp")) {
        if (n < 1)
            n = 1;
        if (Upolyd) {
            if (n > u.mhmax)
                u.mhmax = (int) n;
            u.mh = (int) n;
        } else {
            if (n > u.uhpmax)
                u.uhpmax = (int) n;
            u.uhp = (int) n;
        }
    } else if (is(what, "hpmax")) {
        if (n < 1)
            n = 1;
        if (Upolyd) {
            u.mhmax = (int) n;
            if (u.mh > u.mhmax)
                u.mh = u.mhmax;
        } else {
            u.uhpmax = (int) n;
            if (u.uhp > u.uhpmax)
                u.uhp = u.uhpmax;
        }
    } else if (is(what, "pw")) {
        if (n < 0)
            n = 0;
        if (n > u.uenmax)
            u.uenmax = (int) n;
        u.uen = (int) n;
    } else if (is(what, "pwmax")) {
        if (n < 0)
            n = 0;
        u.uenmax = (int) n;
        if (u.uen > u.uenmax)
            u.uen = u.uenmax;
    } else if (is(what, "luck")) {
        u.uluck = (schar) (n > LUCKMAX ? LUCKMAX : n < LUCKMIN ? LUCKMIN : n);
    } else if (is(what, "align")) {
        u.ualign.record = (int) n;
    } else if (is(what, "gold")) {
        set_gold(n);
    } else if (is(what, "hunger")) {
        u.uhunger = (int) n;
        newuhs(FALSE);
    } else if (is(what, "prayer")) {
        /* the prayer timeout: 0 lets the next prayer be heard at once */
        u.ublesscnt = n < 0 ? 0 : (int) n;
    } else if (is(what, "practice")) {
        /* practice with what is wielded, by the ordinary way (use_skill) */
        use_skill(uwep_skill_type(), n < 0 ? 0 : (int) n);
    } else {
        for (i = 0; i < SIZE(attrs); i++)
            if (is(what, attrs[i].name)) {
                if (n < 3)
                    n = 3;
                if (n > (attrs[i].a == A_STR ? STR19(25) : 25))
                    n = attrs[i].a == A_STR ? STR19(25) : 25;
                ABASE(attrs[i].a) = AMAX(attrs[i].a) = (schar) n;
                break;
            }
        if (i == SIZE(attrs)) {
            pline("Unknown: char %s.", what);
            return;
        }
    }
    context.botl = context.botlx = 1;
    (void) encumber_msg();
    pline("%s set to %ld.", what, n);
}

static void
dbg_heal()
{
    if (Upolyd)
        u.mh = u.mhmax;
    else
        u.uhp = u.uhpmax;
    u.uen = u.uenmax;
    make_blinded(0L, TRUE);
    make_confused(0L, TRUE);
    make_stunned(0L, TRUE);
    make_hallucinated(0L, TRUE, 0L);
    make_sick(0L, (char *) 0, TRUE, SICK_ALL);
    make_vomiting(0L, TRUE);
    make_slimed(0L, (char *) 0);
    make_stoned(0L, (char *) 0, 0, (char *) 0);
    if (u.uhunger < 900) {
        u.uhunger = 900;
        newuhs(FALSE);
    }
    context.botl = 1;
    pline("You are healed.");
}

static void
dbg_mon(line)
const char *line;
{
    const char *what = ntok > 1 ? tok[1] : "";
    struct monst *m, *next;
    int i, x, y;
    long n;

    if (is(what, "list")) {
        winid win = create_nhwindow(NHW_TEXT);
        char buf[BUFSZ];
        int cnt = 0;

        for (m = fmon; m; m = m->nmon) {
            if (DEADMONSTER(m))
                continue;
            Sprintf(buf, "<%2d,%2d> %-24s hp %d/%d%s%s%s", m->mx, m->my,
                    m->data->mname, m->mhp, m->mhpmax,
                    m->mtame ? " tame" : m->mpeaceful ? " peaceful" : "",
                    m->msleeping || !m->mcanmove ? " asleep" : "",
                    m->mundetected ? " hiding" : "");
            putstr(win, 0, buf);
            cnt++;
        }
        Sprintf(buf, "%d monster%s on this level.", cnt, plur(cnt));
        putstr(win, 0, buf);
        display_nhwindow(win, TRUE);
        destroy_nhwindow(win);
        return;
    }
    if (is(what, "add")) {
        char name[BUFSZ];
        int mndx, made = 0, last = ntok;
        long count = 1;
        boolean at = FALSE, tame = FALSE, peace = FALSE, hostile = FALSE,
                asleep = FALSE;

        /* the modifiers come after the name; take them off the end */
        while (last > 2) {
            const char *t = tok[last - 1];

            if (is(t, "asleep"))
                asleep = TRUE;
            else if (is(t, "tame"))
                tame = TRUE;
            else if (is(t, "peaceful"))
                peace = TRUE;
            else if (is(t, "hostile"))
                hostile = TRUE;
            else if (last > 4 && is(tok[last - 3], "at") && num(tok[last - 2], &n)
                     && num(t, &n)) {
                i = last - 2;
                if (!pos_at(&i, &x, &y)) {
                    pline("<%s,%s> is off the map.", tok[last - 2], t);
                    return;
                }
                at = TRUE;
                last -= 2;
            } else if (num(t, &n) && last > 3) {
                count = n;
            } else
                break;
            last--;
        }
        name[0] = '\0';
        for (i = 2; i < last; i++) {
            if (i > 2)
                Strcat(name, " ");
            Strcat(name, tok[i]);
        }
        mndx = name[0] ? name_to_mon(name) : NON_PM;
        if (mndx < LOW_PM) {
            pline("No monster is called \"%s\".", name);
            return;
        }
        if (count < 1)
            count = 1;
        if (count > 200)
            count = 200;
        while (count-- > 0) {
            coord cc;

            if (at && !made) {
                cc.x = x, cc.y = y;
                if (m_at(x, y) || (x == u.ux && y == u.uy))
                    (void) enexto(&cc, x, y, &mons[mndx]);
            } else if (!enexto(&cc, at ? x : u.ux, at ? y : u.uy, &mons[mndx]))
                break;
            m = makemon(&mons[mndx], cc.x, cc.y, NO_MM_FLAGS);
            if (!m)
                break;
            made++;
            if (tame)
                (void) tamedog(m, (struct obj *) 0);
            else if (peace)
                m->mpeaceful = 1, m->mtame = 0;
            else if (hostile)
                m->mpeaceful = 0, m->mtame = 0;
            m->msleeping = asleep ? 1 : 0;
            newsym(m->mx, m->my);
        }
        pline("%d %s made.", made, made == 1 ? mons[mndx].mname : makeplural(mons[mndx].mname));
        return;
    }
    if (is(what, "kill")) {
        int killed = 0;

        if (ntok > 2 && is(tok[2], "all")) {
            for (m = fmon; m; m = next) {
                next = m->nmon;
                if (DEADMONSTER(m) || m->mtame || m->isshk || m->ispriest
                    || m->isgd)
                    continue;
                mongone(m);
                killed++;
            }
        } else {
            i = 2;
            if (pos_at(&i, &x, &y)) {
                if ((m = m_at(x, y)) != 0) {
                    mongone(m);
                    killed++;
                }
            } else {
                int mndx = ntok > 2 ? name_to_mon(rest_from(line, 2)) : NON_PM;

                if (mndx < LOW_PM) {
                    pline("Usage: mon kill <x> <y> | all | <monster>");
                    return;
                }
                for (m = fmon; m; m = next) {
                    next = m->nmon;
                    if (!DEADMONSTER(m) && monsndx(m->data) == mndx) {
                        mongone(m);
                        killed++;
                    }
                }
            }
        }
        docrt();
        pline("%d monster%s removed.", killed, plur(killed));
        return;
    }
    if (is(what, "set")) {
        i = 2;
        if (!pos_at(&i, &x, &y) || !(m = m_at(x, y)) || i >= ntok) {
            pline("Usage: mon set <x> <y> hp <n>|tame|peaceful|hostile|asleep|awake (a monster must stand there)");
            return;
        }
        if (is(tok[i], "hp") && i + 1 < ntok && num(tok[i + 1], &n) && n > 0) {
            m->mhp = (int) n;
            if (m->mhpmax < m->mhp)
                m->mhpmax = m->mhp;
        } else if (is(tok[i], "tame")) {
            (void) tamedog(m, (struct obj *) 0);
        } else if (is(tok[i], "peaceful")) {
            m->mtame = 0, m->mpeaceful = 1;
        } else if (is(tok[i], "hostile")) {
            m->mtame = 0, m->mpeaceful = 0;
        } else if (is(tok[i], "asleep")) {
            m->msleeping = 1;
        } else if (is(tok[i], "awake")) {
            m->msleeping = 0, m->mcanmove = 1, m->mfrozen = 0;
        } else {
            pline("Unknown: mon set ... %s.", tok[i]);
            return;
        }
        newsym(x, y);
        pline("%s: hp %d/%d%s%s.", m->data->mname, m->mhp, m->mhpmax,
              m->mtame ? ", tame" : m->mpeaceful ? ", peaceful" : ", hostile",
              m->msleeping ? ", asleep" : "");
        return;
    }
    pline("Usage: mon add|kill|set|list ...");
}

static struct obj *
make_item(text)
const char *text;
{
    char buf[BUFSZ];
    struct obj *o;

    (void) strncpy(buf, text, sizeof buf - 1);
    buf[sizeof buf - 1] = '\0';
    if (!buf[0])
        return (struct obj *) 0;
    o = readobjnam(buf, (struct obj *) 0);
    if (!o || o == &zeroobj) {
        pline("Nothing fits \"%s\".", text);
        return (struct obj *) 0;
    }
    return o;
}

static void
equip(o)
struct obj *o;
{
    long mask = 0L;

    if (o->oclass == WEAPON_CLASS || is_weptool(o)) {
        setuwep(o);
        return;
    }
    if (o->oclass == ARMOR_CLASS) {
        mask = is_suit(o) ? W_ARM : is_cloak(o) ? W_ARMC : is_helmet(o) ? W_ARMH
               : is_shield(o) ? W_ARMS : is_gloves(o) ? W_ARMG
               : is_boots(o) ? W_ARMF : is_shirt(o) ? W_ARMU : 0L;
        if (mask == W_ARMS && uwep && bimanual(uwep))
            setuwep((struct obj *) 0);
    } else if (o->oclass == RING_CLASS) {
        mask = !uleft ? W_RINGL : W_RINGR;
    } else if (o->oclass == AMULET_CLASS) {
        mask = W_AMUL;
    } else if (o->otyp == BLINDFOLD || o->otyp == TOWEL || o->otyp == LENSES) {
        mask = W_TOOL;
    }
    if (!mask) {
        pline("That cannot be worn or wielded; it is in your pack.");
        return;
    }
    setworn(o, mask);
    set_wear(o);
}

static void
dbg_item(line)
const char *line;
{
    const char *what = ntok > 1 ? tok[1] : "";
    struct obj *o;
    long n;

    if (is(what, "add") || is(what, "equip")) {
        if (!(o = make_item(rest_from(line, 2))))
            return;
        if (is(what, "equip")) {
            o = addinv(o);
            equip(o);
            prinv((char *) 0, o, 0L);
        } else {
            (void) hold_another_object(o, "Oops!  %s to the floor!",
                                       The(aobjnam(o, "slip")), (const char *) 0);
        }
        update_inventory();
        context.botl = 1;
        return;
    }
    if (ntok < 3 || strlen(tok[2]) != 1) {
        pline("Usage: item add <description> | equip <description> | del <letter> | set <letter> ...");
        return;
    }
    for (o = invent; o; o = o->nobj)
        if (o->invlet == tok[2][0])
            break;
    if (!o) {
        pline("Nothing in your pack has the letter %s.", tok[2]);
        return;
    }
    if (is(what, "del")) {
        if (o->owornmask)
            remove_worn_item(o, FALSE);
        useupall(o);
        update_inventory();
        pline("Gone.");
        return;
    }
    if (is(what, "set") && ntok > 3) {
        const char *f = tok[3];
        boolean hasn = ntok > 4 && num(tok[4], &n);

        if ((is(f, "enchant") || is(f, "charges")) && hasn) {
            o->spe = (schar) (n > 127 ? 127 : n < -127 ? -127 : n);
        } else if (is(f, "qty") && hasn && n > 0) {
            o->quan = n;
            o->owt = weight(o);
        } else if (is(f, "blessed")) {
            uncurse(o);
            bless(o);
        } else if (is(f, "uncursed")) {
            uncurse(o);
            unbless(o);
        } else if (is(f, "cursed")) {
            unbless(o);
            curse(o);
        } else if (is(f, "proof")) {
            o->oerodeproof = 1;
            o->oeroded = o->oeroded2 = 0;
        } else if (is(f, "identified")) {
            fully_identify_obj(o);
        } else {
            pline("Usage: item set <letter> enchant <n>|charges <n>|qty <n>|blessed|uncursed|cursed|proof|identified");
            return;
        }
        o->bknown = 1;
        update_inventory();
        context.botl = 1;
        (void) encumber_msg();
        prinv((char *) 0, o, 0L);
        return;
    }
    pline("Usage: item add|equip|del|set ...");
}

static void
recount_features()
{
    register int x, y;

    level.flags.nfountains = level.flags.nsinks = 0;
    for (x = 1; x < COLNO; x++)
        for (y = 0; y < ROWNO; y++) {
            if (levl[x][y].typ == FOUNTAIN)
                level.flags.nfountains++;
            else if (levl[x][y].typ == SINK)
                level.flags.nsinks++;
        }
}

static const struct {
    const char *name;
    int typ;
} terrains[] = {
    { "floor", ROOM }, { "room", ROOM }, { "corridor", CORR },
    { "stone", STONE }, { "rock", STONE }, { "wall", HWALL },
    { "door", DOOR }, { "water", POOL }, { "pool", POOL },
    { "moat", MOAT }, { "lava", LAVAPOOL }, { "ice", ICE },
    { "fountain", FOUNTAIN }, { "sink", SINK }, { "altar", ALTAR },
    { "throne", THRONE }, { "grave", GRAVE }, { "tree", TREE },
    { "bars", IRONBARS }, { "air", AIR }, { "cloud", CLOUD },
    { "sdoor", SDOOR }, { "scorr", SCORR },
};

static void
dbg_terrain()
{
    int i = 1, x, y, k, typ = -1;
    char *arg = 0;
    struct rm *lev;
    struct trap *t;

    if (!pos_at(&i, &x, &y) || i >= ntok) {
        pline("Usage: terrain <x> <y> <type>");
        return;
    }
    if ((arg = index(tok[i], ':')) != 0)
        *arg++ = '\0';
    for (k = 0; k < SIZE(terrains); k++)
        if (is(tok[i], terrains[k].name)) {
            typ = terrains[k].typ;
            break;
        }
    if (typ < 0) {
        pline("Unknown terrain \"%s\".", tok[i]);
        return;
    }
    if (x == u.ux && y == u.uy && (IS_ROCK(typ) || typ == IRONBARS || typ == TREE)) {
        pline("Not on your own square.");
        return;
    }
    lev = &levl[x][y];
    if (IS_ROCK(typ) || typ == TREE || typ == IRONBARS || typ == POOL
        || typ == MOAT || typ == LAVAPOOL) {
        if ((t = t_at(x, y)) != 0)
            deltrap(t);
    }
    /* a hidden door keeps the wall's own look: its wall mode (the low bits
       of flags) and which way the wall runs; cvt_sdoor_to_door() makes the
       door closed when it is found */
    if (typ == SDOOR) {
        int wm = IS_WALL(lev->typ) ? (lev->wall_info & WM_MASK) : 0;
        /* which way the wall runs: its own type says for a straight piece;
           a corner or a T, and anything that is not a wall, goes by the
           squares to its left and right */
#define WH_WALLISH(xx, yy) (isok(xx, yy) && (IS_WALL(levl[xx][yy].typ) \
                                             || IS_DOOR(levl[xx][yy].typ) \
                                             || levl[xx][yy].typ == SDOOR))
        int horiz = lev->typ == HWALL
                    || (lev->typ != VWALL && WH_WALLISH(x - 1, y)
                        && WH_WALLISH(x + 1, y));
#undef WH_WALLISH

        lev->typ = SDOOR;
        lev->flags = wm;
        lev->horizontal = horiz ? 1 : 0;
    } else {
        lev->typ = typ;
        lev->flags = 0;
        lev->horizontal = 0;
    }
    if (typ == DOOR) {
        lev->doormask = !arg || is(arg, "closed") ? D_CLOSED
                        : is(arg, "open") ? D_ISOPEN
                          : is(arg, "locked") ? D_LOCKED
                            : is(arg, "broken") ? D_BROKEN : D_NODOOR;
    } else if (typ == ALTAR) {
        /* altar:lawful|neutral|chaotic|own; without one it is unaligned */
        lev->altarmask = !arg ? AM_NONE
                         : is(arg, "lawful") ? AM_LAWFUL
                           : is(arg, "neutral") ? AM_NEUTRAL
                             : is(arg, "chaotic") ? AM_CHAOTIC
                               : is(arg, "own") ? Align2amask(u.ualign.type)
                                 : AM_NONE;
    } else if (typ == HWALL) {
        wallification(max(1, x - 1), max(0, y - 1), min(COLNO - 1, x + 1),
                      min(ROWNO - 1, y + 1));
    }
    recount_features();
    if (does_block(x, y, lev))
        block_point(x, y);
    else
        unblock_point(x, y);
    vision_full_recalc = 1;
    lev->seenv = SVALL;
    map_background(x, y, 1);
    newsym(x, y);
    docrt();
    pline("<%d,%d> is now %s.", x, y, terrains[k].name);
}

static void
dbg_trap(line)
const char *line;
{
    int i = 1, x, y, k;
    struct trap *t;
    const char *name;

    if (!pos_at(&i, &x, &y) || i >= ntok) {
        pline("Usage: trap <x> <y> <trap name|none>");
        return;
    }
    name = rest_from(line, i);
    if ((t = t_at(x, y)) != 0)
        deltrap(t);
    if (is(name, "none")) {
        newsym(x, y);
        pline("No trap on <%d,%d>.", x, y);
        return;
    }
    for (k = 1; k < TRAPNUM; k++)
        if (!strcmpi(name, defsyms[trap_to_defsym(k)].explanation))
            break;
    if (k == TRAPNUM) {
        pline("No trap is called \"%s\" (try: arrow trap, pit, teleportation trap, magic portal ...).", name);
        return;
    }
    if (!(t = maketrap(x, y, k))) {
        pline("No trap can be put there.");
        return;
    }
    t->tseen = 1;
    newsym(x, y);
    pline("%s on <%d,%d>.", An(defsyms[trap_to_defsym(k)].explanation), x, y);
}

/* ------------------------------------------------------------------------
 * entry points
 * ------------------------------------------------------------------------ */

/* Run one line. Returns 0: debug commands take no game time. */
int
wh_debug_run(line)
const char *line;
{
    char copy[BUFSZ];
    const char *c;

    if (!line)
        return 0;
    while (*line == ' ' || *line == '\t')
        line++;
    if (!*line)
        return 0;
    (void) strncpy(copy, line, sizeof copy - 1);
    copy[sizeof copy - 1] = '\0';
    split(copy);
    if (!ntok)
        return 0;
    c = tok[0];

    if (is(c, "help") || is(c, "?")) {
        dbg_help();
        return 0;
    }
    if (!wizard) {
        if (yn("Turn on debug mode? This game will no longer count for the records.") != 'y')
            return 0;
        wizard = TRUE;
        discover = FALSE;
        context.botl = context.botlx = 1;
        pline("Debug mode is on.");
    }

    if (is(c, "fullmap")) {
        int v = onoff(ntok > 1 ? tok[1] : (char *) 0, wh_fullmap);

        if (v < 0)
            pline("Usage: fullmap [on|off]");
        else
            set_fullmap(v ? TRUE : FALSE);
    } else if (is(c, "map")) {
        do_mapping();
    } else if (is(c, "light")) {
        int v = onoff(ntok > 1 ? tok[1] : (char *) 0, FALSE);

        dbg_light(v != 0);
    } else if (is(c, "tp")) {
        dbg_tp();
    } else if (is(c, "level")) {
        dbg_level(copy);
    } else if (is(c, "char")) {
        dbg_char(copy);
    } else if (is(c, "heal")) {
        dbg_heal();
    } else if (is(c, "mon")) {
        dbg_mon(copy);
    } else if (is(c, "item")) {
        dbg_item(copy);
    } else if (is(c, "identify")) {
        identify_pack(0, FALSE);
        update_inventory();
    } else if (is(c, "terrain")) {
        dbg_terrain();
    } else if (is(c, "trap")) {
        dbg_trap(copy);
    } else {
        pline("Unknown debug command \"%s\"; \"help\" lists them.", c);
    }
    if (wh_fullmap) {
        wh_fullmap_apply();
        flush_screen(1);
    }
    report_state();
    return 0;
}

/* the extended command "#debug": ask for the line */
int
dowhdebug(VOID_ARGS)
{
    char buf[BUFSZ];

    buf[0] = '\0';
    getlin("Debug command (\"help\" lists them):", buf);
    (void) mungspaces(buf);
    if (!buf[0] || buf[0] == '\033')
        return 0;
    return wh_debug_run(buf);
}
