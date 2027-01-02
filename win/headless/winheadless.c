/* NetHack 3.6 -- winheadless.c */
/* Headless window port for JSON protocol over stdio/WebSocket */

#include "hack.h"
#include "dlb.h"
#include "func_tab.h"  /* For extcmdlist[] */
#include "whexplore.h"  /* EXPLORE */
#include "whinteract.h" /* INTERACT / ACTION (WebHack-Steam#35) */
#include "whdebug.h"    /* #debug: full map vision */
#include "whgetpos.h"   /* GETPOS / map clicks (WebHack#18) */
#include "whnote.h"     /* NOTE events for the effects pack (WebHack-Steam#77) */
#include "whtutorial.h"
#include "whestimate.h"
#include "whdemo.h"
extern int FDECL(wh_light_sources_json, (char *, int));
extern int FDECL(wh_wall_arms, (int, int));
extern int FDECL(wh_door_arms, (int, int));

/* ---- MAP_FRAME "level": what level this is (protocol/level-info.md) -------
 *
 * The one description of the current level that the engine, the clients and
 * the asset registry share. Every name here is listed in
 * protocol/level-info.json (scripts/level-info.py writes it from the same
 * tables); a client or a registry never invents one.
 */
#define WH_LEVEL_INFO_VERSION 1

/* struct levelflags must keep its size: it is written to save files as it is
   (see sp_variant in rm.h) */
typedef char wh_levelflags_size_check[(sizeof(struct levelflags) == 8) ? 1 : -1];

/* The engine's room types by the name the protocol uses. Every kind of shop
   is "shop". */
static const char *
wh_room_type_name(rtype)
int rtype;
{
    switch (rtype) {
    case COURT:     return "throne";
    case SWAMP:     return "swamp";
    case VAULT:     return "vault";
    case BEEHIVE:   return "beehive";
    case MORGUE:    return "morgue";
    case BARRACKS:  return "barracks";
    case ZOO:       return "zoo";
    case DELPHI:    return "delphi";
    case TEMPLE:    return "temple";
    case LEPREHALL: return "leprechaun";
    case COCKNEST:  return "nest";
    case ANTHOLE:   return "anthole";
    default:        return rtype >= SHOPBASE ? "shop" : (const char *) 0;
    }
}

/* The Wizard's Tower is not an mkroom: on its three levels it is the region
   that level teleporting keeps out of (In_W_tower() in dungeon.c), walls
   included. It is sent as a room of this type. */
#define WH_ROOM_WIZTOWER "wiztower"

/* Has the hero seen any square of this room? Nothing about a room is sent
   before that: an undiscovered vault must not show up in the frame. */
static int
wh_room_seen(r)
struct mkroom *r;
{
    int x, y;

    if (wh_fullmap)
        return 1;
    for (x = r->lx; x <= r->hx; x++)
        for (y = r->ly; y <= r->hy; y++)
            if (isok(x, y) && levl[x][y].seenv)
                return 1;
    return 0;
}

static int
wh_level_info_json(buf, len)
char *buf;
int len;
{
    char file[24], role[4];
    const char *p;
    int pos = 0, i, n = 0;

    wh_level_file(file);
    role[0] = '\0';
    if (In_quest(&u.uz)) {
        for (i = 0; i < 3 && urole.filecode[i]; i++)
            role[i] = lowc(urole.filecode[i]);
        role[i] = '\0';
    }
    pos += snprintf(buf + pos, len - pos, ",\"level\":{\"v\":%d,\"branch\":\"", WH_LEVEL_INFO_VERSION);
    for (p = dungeons[u.uz.dnum].dname; *p && pos < len - 8; p++) {
        if (*p == '"' || *p == '\\')
            buf[pos++] = '\\';
        buf[pos++] = *p;
    }
    pos += snprintf(buf + pos, len - pos, "\",\"dlevel\":%d,\"depth\":%d,\"file\":\"%s\"",
                    (int) u.uz.dlevel, (int) depth(&u.uz), file);
    if (role[0])
        pos += snprintf(buf + pos, len - pos, ",\"role\":\"%s\"", role);
    pos += snprintf(buf + pos, len - pos, ",\"rooms\":[");
    for (i = 0; i < 2 * MAXNROFROOMS && len - pos > 96; i++) {
        struct mkroom *r = i < MAXNROFROOMS ? &rooms[i] : &subrooms[i - MAXNROFROOMS];
        const char *name;

        if (i < MAXNROFROOMS ? i >= nroom : i - MAXNROFROOMS >= nsubroom)
            continue;
        if (r->hx < 0 || !(name = wh_room_type_name(r->rtype)) || !wh_room_seen(r))
            continue;
        pos += snprintf(buf + pos, len - pos, "%s{\"type\":\"%s\",\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d}",
                        n++ ? "," : "", name, (int) r->lx, (int) r->ly,
                        (int) (r->hx - r->lx + 1), (int) (r->hy - r->ly + 1));
    }
    if (On_W_tower_level(&u.uz) && len - pos > 96) {
        int lx = dndest.nlx > 0 ? dndest.nlx : updest.nlx, ly = dndest.nlx > 0 ? dndest.nly : updest.nly;
        int hx = dndest.nlx > 0 ? dndest.nhx : updest.nhx, hy = dndest.nlx > 0 ? dndest.nhy : updest.nhy;
        struct mkroom tower;

        tower.lx = lx + 1, tower.ly = ly + 1, tower.hx = hx - 1, tower.hy = hy - 1;
        if (lx > 0 && tower.hx >= tower.lx && tower.hy >= tower.ly && wh_room_seen(&tower))
            pos += snprintf(buf + pos, len - pos, "%s{\"type\":\"" WH_ROOM_WIZTOWER "\",\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d}",
                            n++ ? "," : "", (int) tower.lx, (int) tower.ly,
                            (int) (tower.hx - tower.lx + 1), (int) (tower.hy - tower.ly + 1));
    }
    pos += snprintf(buf + pos, len - pos, "]}");
    return pos;
}

#ifdef HEADLESS

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <ctype.h>
#include <errno.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

/* ========================================================================
 * GLOBALS & STATE
 * ======================================================================== */

static FILE *g_out = NULL;
static int g_next_req_id = 1;
static int g_initialized = 0;

/* M2: Map frame buffering */
#define MAP_ROWS 21
#define MAP_COLS 80

typedef struct {
    int glyph;      /* glyph at this position */
    int bkglyph;    /* background glyph */
    unsigned char dirty;  /* 1 if updated this frame */
} MapCell;

static MapCell g_map[MAP_ROWS][MAP_COLS];
static int g_cursor_x = 0;
static int g_cursor_y = 0;
static int g_map_dirty = 0;  /* 1 if map needs redraw */

/* WebHack#18: getpos() state */
static char g_last_message[512] = "";
static int g_in_getpos = 0;

/* M3: Menu state */
#define MAX_MENU_ITEMS 512

typedef struct {
    anything identifier;   /* item identifier (from game) */
    char text[512];        /* display text */
    char accel;            /* accelerator key ('a', 'b', etc.) */
    char group_accel;      /* group selector */
    int glyph;             /* glyph for rendering */
    int attr;              /* text attributes */
    boolean selectable;    /* can be selected? */
    boolean selected;      /* is selected? */
    long count;            /* count (for selection) */
} MenuItem;

typedef struct {
    int menu_id;
    winid window;
    MenuItem items[MAX_MENU_ITEMS];
    int item_count;
    char prompt[512];
    int how;               /* PICK_NONE, PICK_ONE, PICK_ANY */
    boolean active;
    boolean deferred;      /* WebHack-Steam#35: held back while an ACTION's
                              chosen objects may answer it */
} MenuState;

static MenuState g_menu = {0};
static int g_next_menu_id = 1;
static void emit_menu_begin(void);
static void emit_menu_item(int idx);
static void emit_menu_end(void);

/* M4: Status field cache */
typedef struct {
    char title[256];       /* Character name and title */
    char str[32];          /* Strength (can be "18/**") */
    char dex[32];          /* Dexterity */
    char con[32];          /* Constitution */
    char intel[32];        /* Intelligence */
    char wis[32];          /* Wisdom */
    char cha[32];          /* Charisma */
    char align[32];        /* Alignment */
    long gold;             /* Gold/money */
    int hp;
    int hpmax;
    int pw;
    int pwmax;
    int ac;
    int xlvl;
    int dlvl;
    long exp;
    int enc;
    int hunger;            /* Hunger level */
    unsigned long cond;
    long turn;
    long score;            /* Score */
} StatusCache;

static StatusCache g_status = {0};

/* ========================================================================
 * UTILITIES
 * ======================================================================== */

static long
now_ms(void)
{
    struct timespec ts;
#if defined(_WIN32)
    timespec_get(&ts, TIME_UTC);
#else
    clock_gettime(CLOCK_REALTIME, &ts);
#endif
    return (long)(ts.tv_sec * 1000L + ts.tv_nsec / 1000000L);
}

/* JSON string escaping (minimal - handle quotes, backslashes, newlines) */
static void
json_escape(const char *src, char *dst, size_t dstsz)
{
    size_t i = 0;
    while (*src && i + 2 < dstsz) {
        if (*src == '"' || *src == '\\') {
            dst[i++] = '\\';
            dst[i++] = *src++;
        } else if (*src == '\n') {
            dst[i++] = '\\';
            dst[i++] = 'n';
            src++;
        } else if (*src == '\r') {
            dst[i++] = '\\';
            dst[i++] = 'r';
            src++;
        } else if (*src == '\t') {
            dst[i++] = '\\';
            dst[i++] = 't';
            src++;
        } else {
            dst[i++] = *src++;
        }
    }
    dst[i] = '\0';
}

/* ========================================================================
 * OUTPUT: EVENTS
 * ======================================================================== */

static void
emit_event(const char *kind, const char *json_data)
{
    long ts = now_ms();
    if (!g_out) g_out = stdout;
    
    if (json_data && *json_data) {
        fprintf(g_out, "{\"v\":1,\"type\":\"EVENT\",\"kind\":\"%s\",\"ts\":%ld,\"data\":%s}\n",
                kind, ts, json_data);
    } else {
        fprintf(g_out, "{\"v\":1,\"type\":\"EVENT\",\"kind\":\"%s\",\"ts\":%ld}\n",
                kind, ts);
    }
    fflush(g_out);
}

/* msgid: the English original of a pline() message (WebHack-Steam#77), or
   NULL. The client binds its effects to it, whatever the UI language. */
static void
emit_message_page(const char *text, const char *style, const char *msgid,
                  int page, int gap)
{
    char mark[48];

    char escaped[8192];
    json_escape(text, escaped, sizeof(escaped));
    
    char buf[16384];
    if (msgid && *msgid) {
        char escaped_id[4096];
        json_escape(msgid, escaped_id, sizeof(escaped_id));
        snprintf(buf, sizeof(buf), "{\"text\":\"%s\",\"style\":\"%s\",\"msgid\":\"%s\"}",
                 escaped, style, escaped_id);
    } else {
        mark[0] = '\0';
        if (page)
            snprintf(mark, sizeof mark, ",\"page\":%d%s", page,
                     gap ? ",\"gap\":true" : "");
        snprintf(buf, sizeof(buf), "{\"text\":\"%s\",\"style\":\"%s\"%s}",
                 escaped, style, mark);
    }
    emit_event("MESSAGE", buf);
}

static void
emit_message_id(const char *text, const char *style, const char *msgid)
{
    emit_message_page(text, style, msgid, 0, 0);
}

static void
emit_message(const char *text, const char *style)
{
    emit_message_id(text, style, (const char *) 0);
}

/* WebHack-Steam#77: see whnote.h */
void
wh_note(const char *id, int glyph, const char *text)
{
    char eid[256], etext[2048], buf[2600];

    json_escape(id ? id : "", eid, sizeof eid);
    json_escape(text ? text : "", etext, sizeof etext);
    snprintf(buf, sizeof buf, "{\"id\":\"%s\",\"glyph\":%d,\"text\":\"%s\"}",
             eid, glyph, etext);
    emit_event("NOTE", buf);
}

void
wh_note_at(const char *id, int x, int y, int glyph, const char *text)
{
    char eid[256], etext[2048], buf[2700];

    json_escape(id ? id : "", eid, sizeof eid);
    json_escape(text ? text : "", etext, sizeof etext);
    snprintf(buf, sizeof buf,
             "{\"id\":\"%s\",\"x\":%d,\"y\":%d,\"glyph\":%d,\"text\":\"%s\"}",
             eid, x, y, glyph, etext);
    emit_event("NOTE", buf);
}

void
wh_note_from(const char *id, int fx, int fy, int x, int y, int glyph,
             const char *text)
{
    char eid[256], etext[2048], buf[2760];

    json_escape(id ? id : "", eid, sizeof eid);
    json_escape(text ? text : "", etext, sizeof etext);
    snprintf(buf, sizeof buf,
             "{\"id\":\"%s\",\"x\":%d,\"y\":%d,\"fx\":%d,\"fy\":%d,"
             "\"glyph\":%d,\"text\":\"%s\"}",
             eid, x, y, fx, fy, glyph, etext);
    emit_event("NOTE", buf);
}

/* Monster steps (collvey/webhack-engine#101): see whnote.h. Where each
   monster was last placed on this level, by m_id (a small open table; a
   monster missing from it has no step to report), and the steps waiting for
   the next frame. */
#define MOVES_MAX 96
#define LASTPOS_N 512
static struct { unsigned id; xchar x, y; } g_lastpos[LASTPOS_N];
static struct { unsigned id; int glyph; xchar fx, fy, tx, ty; char sf, st; } g_steps[MOVES_MAX];
static int g_nsteps = 0;
/* Deaths the hero saw since the last map frame (whnote.h, wh_mon_died). */
#define DIED_MAX 64
static struct { unsigned id; xchar x, y; char you; } g_died[DIED_MAX];
static int g_ndied;


void
wh_moves_level(void)
{
    memset(g_lastpos, 0, sizeof g_lastpos);
    g_nsteps = 0;
    g_ndied = 0;
}

void
wh_mon_placed(struct monst *mon, int x, int y)
{
    unsigned id = mon->m_id;
    int h = (int) (id % LASTPOS_N), k, slot = -1, px = -1, py = -1;

    if (!id) return;
    for (k = 0; k < LASTPOS_N; k++) {
        int i = (h + k) % LASTPOS_N;

        if (g_lastpos[i].id == id) { slot = i; px = g_lastpos[i].x; py = g_lastpos[i].y; break; }
        if (!g_lastpos[i].id) { slot = i; break; }
    }
    if (slot < 0) return; /* full: forget nothing, report nothing */
    g_lastpos[slot].id = id;
    g_lastpos[slot].x = (xchar) x;
    g_lastpos[slot].y = (xchar) y;
    if (px < 0 || (px == x && py == y) || abs(px - x) > 1 || abs(py - y) > 1)
        return;
    if (Hallucination || !program_state.in_moveloop || g_nsteps >= MOVES_MAX)
        return;
    if (M_AP_TYPE(mon) == M_AP_FURNITURE || M_AP_TYPE(mon) == M_AP_OBJECT)
        return;
    {
        /* seen before the step: mon->mx/my is still the old square when the
           caller is place_monster() */
        int sf = (mon->mx == px && mon->my == py) ? (canspotmon(mon) ? 1 : 0)
                                                  : (cansee(px, py) ? 1 : 0);
        int st;
        xchar ox = mon->mx, oy = mon->my;

        mon->mx = x, mon->my = y;
        st = canspotmon(mon) ? 1 : 0;
        mon->mx = ox, mon->my = oy;
        if (!sf && !st) return;
        g_steps[g_nsteps].id = id;
        g_steps[g_nsteps].glyph = mon->mtame ? pet_to_glyph(mon, rn2_on_display_rng)
                                             : mon_to_glyph(mon, rn2_on_display_rng);
        g_steps[g_nsteps].fx = (xchar) px; g_steps[g_nsteps].fy = (xchar) py;
        g_steps[g_nsteps].tx = (xchar) x; g_steps[g_nsteps].ty = (xchar) y;
        g_steps[g_nsteps].sf = (char) sf; g_steps[g_nsteps].st = (char) st;
        g_nsteps++;
    }
}

void
wh_mon_died(struct monst *mon)
{
    if (!mon->m_id || Hallucination || !program_state.in_moveloop || g_ndied >= DIED_MAX)
        return;
    if (!canspotmon(mon) && !cansee(mon->mx, mon->my))
        return;
    g_died[g_ndied].id = mon->m_id;
    g_died[g_ndied].x = mon->mx;
    g_died[g_ndied].y = mon->my;
    g_died[g_ndied].you = context.mon_moving ? 0 : 1;
    g_ndied++;
}

static void
flush_moves(void)
{
    char buf[MOVES_MAX * 80 + 32];
    int i, n;

    if (!g_nsteps) return;
    n = snprintf(buf, sizeof buf, "{\"steps\":[");
    for (i = 0; i < g_nsteps && n < (int) sizeof buf - 90; i++)
        n += snprintf(buf + n, sizeof buf - n,
                      "%s{\"id\":%u,\"glyph\":%d,\"from\":[%d,%d],\"to\":[%d,%d],\"seen\":[%d,%d]}",
                      i ? "," : "", g_steps[i].id, g_steps[i].glyph, g_steps[i].fx, g_steps[i].fy,
                      g_steps[i].tx, g_steps[i].ty, g_steps[i].sf, g_steps[i].st);
    snprintf(buf + n, sizeof buf - n, "]}");
    g_nsteps = 0;
    emit_event("MOVES", buf);
}

/* Achievement progress (WebHack-Steam achievements): see whnote.h.
   PROGRESS is the state the client's milestones are read from. It is sent
   whenever it differs from the one sent last: before each wait for input,
   and once more when the game ends. */
static char g_progress_last[640];

void
wh_progress_emit(void)
{
    char buf[640], erole[32], erace[32], eloc[64], edun[96];
    long achieve = 0L, conduct = 0L;
    s_level *sl;

    if (!program_state.in_moveloop && !program_state.gameover)
        return;

    /* the bits of the xlogfile's "achieve" and "conduct" fields (topten.c) */
    if (u.uachieve.bell) achieve |= 1L << 0;
    if (u.uachieve.enter_gehennom) achieve |= 1L << 1;
    if (u.uachieve.menorah) achieve |= 1L << 2;
    if (u.uachieve.book) achieve |= 1L << 3;
    if (u.uevent.invoked) achieve |= 1L << 4;
    if (u.uachieve.amulet) achieve |= 1L << 5;
    if (In_endgame(&u.uz)) achieve |= 1L << 6;
    if (Is_astralevel(&u.uz)) achieve |= 1L << 7;
    if (u.uachieve.ascended) achieve |= 1L << 8;
    if (u.uachieve.mines_luckstone) achieve |= 1L << 9;
    if (u.uachieve.finish_sokoban) achieve |= 1L << 10;
    if (u.uachieve.killed_medusa) achieve |= 1L << 11;
    if (u.uroleplay.blind) achieve |= 1L << 12;
    if (u.uroleplay.nudist) achieve |= 1L << 13;

    if (!u.uconduct.food) conduct |= 1L << 0;
    if (!u.uconduct.unvegan) conduct |= 1L << 1;
    if (!u.uconduct.unvegetarian) conduct |= 1L << 2;
    if (!u.uconduct.gnostic) conduct |= 1L << 3;
    if (!u.uconduct.weaphit) conduct |= 1L << 4;
    if (!u.uconduct.killer) conduct |= 1L << 5;
    if (!u.uconduct.literate) conduct |= 1L << 6;
    if (!u.uconduct.polypiles) conduct |= 1L << 7;
    if (!u.uconduct.polyselfs) conduct |= 1L << 8;
    if (!u.uconduct.wishes) conduct |= 1L << 9;
    if (!u.uconduct.wisharti) conduct |= 1L << 10;
    if (!num_genocides()) conduct |= 1L << 11;

    sl = Is_special(&u.uz);
    json_escape(urole.filecode ? urole.filecode : "", erole, sizeof erole);
    json_escape(urace.filecode ? urace.filecode : "", erace, sizeof erace);
    json_escape(sl ? sl->proto : "", eloc, sizeof eloc);
    json_escape(dungeons[u.uz.dnum].dname, edun, sizeof edun);
    snprintf(buf, sizeof buf,
             "{\"role\":\"%s\",\"race\":\"%s\",\"mode\":\"%s\","
             "\"achieve\":%ld,\"conduct\":%ld,\"quest\":%d,\"crowned\":%d,"
             "\"wishes\":%ld,\"genocides\":%d,\"polypiles\":%ld,\"gifts\":%d,"
             "\"deepest\":%d,\"dungeon\":\"%s\",\"loc\":\"%s\",\"qcalled\":%d}",
             erole, erace,
             wizard ? "debug" : discover ? "explore" : "normal",
             achieve, conduct, quest_status.got_quest ? 1 : 0,
             u.uevent.uhand_of_elbereth ? 1 : 0,
             u.uconduct.wishes, num_genocides(), u.uconduct.polypiles,
             (int) u.ugifts, (int) deepest_lev_reached(FALSE), edun, eloc,
             u.uevent.qcalled ? 1 : 0);
    if (!strcmp(buf, g_progress_last))
        return;
    strcpy(g_progress_last, buf);
    emit_event("PROGRESS", buf);
}

/* GAME_END: how the game ended (end.c really_done) */
void
wh_game_end(int how)
{
    static const char *const hows[] = {
        "died", "choked", "poisoned", "starved", "drowned", "burned",
        "dissolved", "crushed", "stoned", "slimed", "genocided", "panic",
        "trickery", "quit", "escaped", "ascended"
    };
    char ekiller[600], buf[900];

    wh_progress_emit();
    json_escape(killer.name, ekiller, sizeof ekiller);
    snprintf(buf, sizeof buf,
             "{\"how\":\"%s\",\"killer\":\"%s\",\"mode\":\"%s\",\"disgrace\":%d}",
             (how >= 0 && how < (int) SIZE(hows)) ? hows[how] : "",
             ekiller, wizard ? "debug" : discover ? "explore" : "normal",
             (how == ESCAPED && Is_astralevel(&u.uz)) ? 1 : 0);
    emit_event("GAME_END", buf);
}

/* protocol/hall.md. LAST_WORD, then a yes/no question: y (the default) ends
   the game for good, n ends it with nothing written. A client that goes back
   to a save need not answer at all. */
boolean
wh_last_word(BOOLEAN_P grave)
{
    char buf[96];

    snprintf(buf, sizeof buf, "{\"grave\":%s,\"mode\":\"%s\"}",
             (grave && !wizard) ? "true" : "false",
             wizard ? "debug" : discover ? "explore" : "normal");
    emit_event("LAST_WORD", buf);
    return (boolean) (yn_function(_("Is this the end?"), ynchars, 'y') != 'n');
}

static char g_grave_left[64];
unsigned wh_heirloom = 0;
static char g_heirloom[BUFSZ];

/* not gold, and nothing that becomes something else in another game
   (resetobjs() in bones.c) */
static boolean
wh_can_bequeath(struct obj *otmp)
{
    return (boolean) (otmp->oclass != COIN_CLASS && otmp != uball
                      && otmp != uchain && !otmp->in_use
                      && otmp->otyp != AMULET_OF_YENDOR
                      && otmp->otyp != CANDELABRUM_OF_INVOCATION
                      && otmp->otyp != BELL_OF_OPENING
                      && otmp->otyp != SPE_BOOK_OF_THE_DEAD);
}

/* One of the hero's things can be left to whoever finds the grave: it is not
   cursed, and it has the hero's name on it. HEIRLOOM, then an ordinary menu. */
void
wh_ask_heirloom(void)
{
    winid win;
    struct obj *otmp;
    menu_item *pick = 0;
    anything any;
    int n = 0;

    wh_heirloom = 0;
    g_heirloom[0] = '\0';
    for (otmp = invent; otmp; otmp = otmp->nobj)
        if (wh_can_bequeath(otmp))
            n++;
    if (!n)
        return;
    emit_event("HEIRLOOM", "{}");
    win = create_nhwindow(NHW_MENU);
    start_menu(win);
    for (otmp = invent; otmp; otmp = otmp->nobj)
        if (wh_can_bequeath(otmp)) {
            any = zeroany;
            any.a_obj = otmp;
            add_menu(win, obj_to_glyph(otmp, rn2_on_display_rng), &any, 0, 0,
                     ATR_NONE, doname(otmp), MENU_UNSELECTED);
        }
    end_menu(win, _("What do you leave to a later hero?"));
    if (select_menu(win, PICK_ONE, &pick) > 0) {
        otmp = pick[0].item.a_obj;
        wh_heirloom = otmp->o_id;
        strncpy(g_heirloom, doname(otmp), sizeof g_heirloom - 1);
        free((genericptr_t) pick);
    }
    destroy_nhwindow(win);
}

void
wh_grave_left(const char *file)
{
    strncpy(g_grave_left, file, sizeof g_grave_left - 1);
}

/* GAME_SCORE: what the game came to, once it is over for good */
void
wh_game_score(int how)
{
    char cause[BUFSZ], ecause[BUFSZ * 3], efile[80], eheir[BUFSZ * 3],
        buf[BUFSZ * 6 + 400];

    formatkiller(cause, sizeof cause, how, TRUE);
    json_escape(cause, ecause, sizeof ecause);
    json_escape(g_grave_left, efile, sizeof efile);
    json_escape(g_grave_left[0] ? g_heirloom : "", eheir, sizeof eheir);
    snprintf(buf, sizeof buf,
             "{\"points\":%ld,\"cause\":\"%s\",\"grave\":\"%s\",\"heirloom\":\"%s\",\"dnum\":%d,"
             "\"dlevel\":%d,\"depth\":%d,\"deepest\":%d,\"turns\":%ld,"
             "\"realtime\":%ld,\"mode\":\"%s\"}",
             (long) u.urexp, ecause, efile, eheir, (int) u.uz.dnum,
             (int) u.uz.dlevel, (int) depth(&u.uz),
             (int) deepest_lev_reached(FALSE), (long) moves,
             (long) urealtime.realtime,
             wizard ? "debug" : discover ? "explore" : "normal");
    emit_event("GAME_SCORE", buf);
}

/* How rare it is that a level comes from the grave that lies there: one in so
   many. The client counts the games that missed every grave they came by
   (Module.graveLuck) and the odds grow: 1/3, 1/2, always. Once one has been
   found in this game they are 1/3 again. */
static int g_grave_luck = -1;

int
wh_grave_odds(void)
{
    if (g_grave_luck < 0) {
#ifdef WH_NATIVE_TEST
        const char *e = getenv("WH_GRAVE_LUCK");

        g_grave_luck = e ? atoi(e) : 0;
#else
        g_grave_luck = EM_ASM_INT({ return Module.graveLuck | 0; });
#endif
    }
    return g_grave_luck >= 2 ? 1 : g_grave_luck == 1 ? 2 : 3;
}

/* GRAVE_MISSED: a grave lies here, and this game does not come upon it */
void
wh_grave_missed(const char *file)
{
    char efile[80], buf[200];

    json_escape(file, efile, sizeof efile);
    snprintf(buf, sizeof buf, "{\"file\":\"%s\",\"turn\":%ld}", efile,
             (long) moves);
    emit_event("GRAVE_MISSED", buf);
}

/* GRAVE: a level has come from what an earlier hero left behind; usable is
   false when the file could not be read (another version) and is gone */
void
wh_grave_found(const char *file, BOOLEAN_P usable)
{
    char efile[80], buf[200];

    if (usable)
        g_grave_luck = 0;
    json_escape(file, efile, sizeof efile);
    snprintf(buf, sizeof buf,
             "{\"file\":\"%s\",\"usable\":%s,\"turn\":%ld}", efile,
             usable ? "true" : "false", (long) moves);
    emit_event("GRAVE", buf);
}

/* WebHack#18: getpos() is waiting for a map position.  prompt is the question
   just shown ("Where do you want to center the cloud?"), goal what getpos()
   asks for, <x,y> the starting cursor, valid whether '$' can show the valid
   positions, shown whether they are showing now (wh_getpos_hilite), browse
   the TER_ bits while browse_map() is only showing the map (else 0). */
static char g_getpos_prompt[1024], g_getpos_goal[1024];
static int g_getpos_x, g_getpos_y, g_getpos_valid;

static void
emit_getpos(int shown)
{
    char buf[2600];

    snprintf(buf, sizeof buf,
             "{\"active\":true,\"prompt\":\"%s\",\"goal\":\"%s\",\"x\":%d,\"y\":%d,\"valid\":%s,\"shown\":%s,\"browse\":%d}",
             g_getpos_prompt, g_getpos_goal, g_getpos_x, g_getpos_y,
             g_getpos_valid ? "true" : "false", shown ? "true" : "false",
             /* browse_map(): the player is only looking at what a detection or
                #terrain shows, no position is wanted.  The TER_ bits say what
                is shown (1 map, 2 traps, 4 objects, 8 monsters, 16 by magic);
                0 for an ordinary getpos (collvey/webhack-client#126) */
             (int) iflags.terrainmode);
    emit_event("GETPOS", buf);
}

void
wh_getpos_begin(const char *goal, int x, int y, BOOLEAN_P valid)
{
    json_escape(g_last_message, g_getpos_prompt, sizeof g_getpos_prompt);
    json_escape(goal ? goal : "", g_getpos_goal, sizeof g_getpos_goal);
    g_getpos_x = x;
    g_getpos_y = y;
    g_getpos_valid = valid ? 1 : 0;
    g_in_getpos = 1;
    emit_getpos(0);
}

/* the '$' valid-position markers went on or off, so the client's
   Show/Hide valid positions button can follow */
void
wh_getpos_hilite(BOOLEAN_P shown)
{
    if (g_in_getpos)
        emit_getpos(shown ? 1 : 0);
}

void
wh_getpos_end(void)
{
    g_in_getpos = 0;
    emit_event("GETPOS", "{\"active\":false}");
}

/* Beams (WebHack-Steam#77): buzz() draws a ray one square at a time with
 * zap glyphs (tmp_at) and erases it before the game waits for input, so no
 * MAP_FRAME ever shows it. The squares are kept here in drawing order
 * (bounces included) and reported as one EVENT RAY {kind, cells:[[x,y],...]}
 * before the next frame; kind is the zap type (0 magic missile ... 7 acid). */
#define RAY_MAX 160
static struct { int x, y; } g_ray[RAY_MAX];
static int g_ray_len = 0;
static int g_ray_kind = -1;

static void
flush_ray(void)
{
    char buf[RAY_MAX * 12 + 64];
    int i, n;

    if (!g_ray_len) return;
    n = snprintf(buf, sizeof buf, "{\"kind\":%d,\"cells\":[", g_ray_kind);
    for (i = 0; i < g_ray_len && n < (int) sizeof buf - 16; i++)
        n += snprintf(buf + n, sizeof buf - n, "%s[%d,%d]", i ? "," : "",
                      g_ray[i].x, g_ray[i].y);
    snprintf(buf + n, sizeof buf - n, "]}");
    g_ray_len = 0;
    g_ray_kind = -1;
    emit_event("RAY", buf);
}

/* Things in flight (collvey/webhack-client#127): see whnote.h. tmp_at()
   reports the squares; the thrower's code says who and whether it hit. The
   event waits for the next frame so the result can still be filled in. */
#define MISSILE_MAX 80
static struct { int x, y; } g_mis[MISSILE_MAX];
static int g_mis_len = 0, g_mis_glyph = -1, g_mis_on = 0, g_mis_have = 0;
static int g_mis_how = 0, g_mis_launcher = 0, g_mis_fx = -1, g_mis_fy = -1;
static int g_mis_hit = -1;
/* what the next flight is, said by the thrower before it starts */
static int g_ctx_how = 0, g_ctx_launcher = 0, g_ctx_fx = -1, g_ctx_fy = -1;

static void
flush_missile(void)
{
    static const char *const hows[] = { "other", "throw", "fire", "mon" };
    static const char *const launchers[] = { "", "bow", "crossbow", "sling" };
    char buf[MISSILE_MAX * 12 + 200];
    int i, n;

    if (!g_mis_have) return;
    g_mis_have = 0;
    g_mis_on = 0;
    if (!g_mis_len) return;
    n = snprintf(buf, sizeof buf, "{\"how\":\"%s\",\"glyph\":%d",
                 hows[g_mis_how & 3], g_mis_glyph);
    if (g_mis_fx >= 0)
        n += snprintf(buf + n, sizeof buf - n, ",\"from\":[%d,%d]",
                      g_mis_fx, g_mis_fy);
    if (g_mis_hit >= 0)
        n += snprintf(buf + n, sizeof buf - n, ",\"hit\":%d", g_mis_hit);
    if (g_mis_launcher > 0 && g_mis_launcher < 4)
        n += snprintf(buf + n, sizeof buf - n, ",\"launcher\":\"%s\"",
                      launchers[g_mis_launcher]);
    n += snprintf(buf + n, sizeof buf - n, ",\"cells\":[");
    for (i = 0; i < g_mis_len && n < (int) sizeof buf - 16; i++)
        n += snprintf(buf + n, sizeof buf - n, "%s[%d,%d]", i ? "," : "",
                      g_mis[i].x, g_mis[i].y);
    snprintf(buf + n, sizeof buf - n, "]}");
    g_mis_len = 0;
    emit_event("MISSILE", buf);
}

void
wh_missile_ctx(int how, int launcher, int fx, int fy)
{
    g_ctx_how = how;
    g_ctx_launcher = launcher;
    g_ctx_fx = fx;
    g_ctx_fy = fy;
}

void
wh_missile_begin(int glyph)
{
    flush_missile(); /* the one before it, in a volley */
    g_mis_have = 1;
    g_mis_on = 1;
    g_mis_len = 0;
    g_mis_glyph = glyph;
    g_mis_hit = -1;
    g_mis_how = g_ctx_how;
    g_mis_launcher = g_ctx_launcher;
    g_mis_fx = g_ctx_fx;
    g_mis_fy = g_ctx_fy;
    g_ctx_how = g_ctx_launcher = 0;
    g_ctx_fx = g_ctx_fy = -1;
}

boolean
wh_missile_flying(void)
{
    return g_mis_on ? TRUE : FALSE;
}

void
wh_missile_cell(int x, int y)
{
    if (!g_mis_on) return;
    if (g_mis_len && g_mis[g_mis_len - 1].x == x && g_mis[g_mis_len - 1].y == y)
        return;
    if (g_mis_len < MISSILE_MAX) {
        g_mis[g_mis_len].x = x;
        g_mis[g_mis_len].y = y;
        g_mis_len++;
    }
}

void
wh_missile_stop(void)
{
    g_mis_on = 0;
}

/* 1: the missile that just flew struck its target; 0: it missed */
void
wh_missile_result(int hit)
{
    if (g_mis_have)
        g_mis_hit = hit ? 1 : 0;
}

/* the square of whoever the missile reached: the engine stops drawing one
   square short of it */
void
wh_missile_target(int x, int y)
{
    if (!g_mis_have) return;
    if (g_mis_len && g_mis[g_mis_len - 1].x == x && g_mis[g_mis_len - 1].y == y)
        return;
    if (g_mis_len < MISSILE_MAX) {
        g_mis[g_mis_len].x = x;
        g_mis[g_mis_len].y = y;
        g_mis_len++;
    }
}

void
wh_explode(int x, int y, int expltype)
{
    static const char *const kinds[] = { "dark", "noxious", "muddy", "wet",
                                         "magical", "fiery", "frosty" };
    char buf[96];

    snprintf(buf, sizeof buf, "{\"x\":%d,\"y\":%d,\"kind\":\"%s\"}", x, y,
             (expltype >= 0 && expltype < 7) ? kinds[expltype] : "magical");
    flush_ray();     /* the ray that led to it comes first */
    flush_missile();
    emit_event("EXPLODE", buf);
}

/* Squares a detection shows (collvey/webhack-client#127): see whnote.h. */
#define REVEAL_MAX 600
static struct { int x, y; } g_rev[REVEAL_MAX];
static int g_rev_len = 0, g_rev_kind = 0;

void
wh_reveal_begin(int kind)
{
    g_rev_kind = kind;
    g_rev_len = 0;
}

void
wh_reveal_cell(int x, int y)
{
    int i;

    if (!g_rev_kind || g_rev_len >= REVEAL_MAX) return;
    for (i = g_rev_len - 1; i >= 0 && i >= g_rev_len - 8; i--)
        if (g_rev[i].x == x && g_rev[i].y == y) return;
    g_rev[g_rev_len].x = x;
    g_rev[g_rev_len].y = y;
    g_rev_len++;
}

void
wh_reveal_end(void)
{
    static const char *const kinds[] = { "", "secret", "objects", "light" };
    static char buf[REVEAL_MAX * 8 + 64];
    int i, n;

    if (!g_rev_kind) return;
    n = snprintf(buf, sizeof buf, "{\"kind\":\"%s\",\"cells\":[",
                 kinds[g_rev_kind & 3]);
    for (i = 0; i < g_rev_len && n < (int) sizeof buf - 16; i++)
        n += snprintf(buf + n, sizeof buf - n, "%s[%d,%d]", i ? "," : "",
                      g_rev[i].x, g_rev[i].y);
    snprintf(buf + n, sizeof buf - n, "]}");
    g_rev_kind = 0;
    g_rev_len = 0;
    emit_event("REVEAL", buf);
}

static void
note_ray_glyph(int x, int y, int glyph)
{
    int kind;

    if (glyph < GLYPH_ZAP_OFF || glyph >= GLYPH_SWALLOW_OFF) return;
    kind = (glyph - GLYPH_ZAP_OFF) >> 2;
    if (g_ray_len && kind != g_ray_kind) flush_ray(); /* another beam */
    g_ray_kind = kind;
    if (g_ray_len < RAY_MAX) {
        g_ray[g_ray_len].x = x;
        g_ray[g_ray_len].y = y;
        g_ray_len++;
    }
}

/* The hit points of the hurt monsters in view, as one number.  A blow that
 * changes nothing on the map's picture (the monster stays where it is) left
 * the map clean, so no frame went out and the client never learned of the
 * hit: no health bar, no damage number, no hit effect until something else
 * redrew the map (collvey/webhack-client#127).  The frame's "mons" list is
 * part of the frame: when it would differ from the last one sent, the map
 * is due. */
static unsigned long g_mons_sent = 0;
static unsigned long
mons_hp_sum(void)
{
    unsigned long h = 5381UL;
    struct monst *mtmp;

    if (Hallucination) return 0UL;
    for (mtmp = fmon; mtmp; mtmp = mtmp->nmon) {
        if (DEADMONSTER(mtmp) || mtmp->mhpmax <= 0 || mtmp->mhp >= mtmp->mhpmax) continue;
        if (!isok(mtmp->mx, mtmp->my) || !canspotmon(mtmp)) continue;
        h = h * 33UL + (unsigned long) mtmp->m_id;
        h = h * 33UL + (unsigned long) mtmp->mhp;
        h = h * 33UL + (unsigned long) (mtmp->mx * 32 + mtmp->my);
    }
    return h;
}
static void
note_mons_hp(void)
{
    if (!g_map_dirty && mons_hp_sum() != g_mons_sent) g_map_dirty = 1;
}

/* What is under the thing shown on a square, or NO_GLYPH: nothing covers it, or the hero has not seen it. */
static int
under_glyph(int x, int y)
{
    int glyph = g_map[y][x].glyph;
    struct trap *t;

    if (glyph == NO_GLYPH || glyph_is_cmap(glyph)
        || !(levl[x][y].seenv || wh_fullmap || (x == u.ux && y == u.uy)))
        return NO_GLYPH;
    t = t_at(x, y);
    return (t && t->tseen) ? cmap_to_glyph(trap_to_defsym(t->ttyp)) : back_to_glyph(x, y);
}

/* A trap disarmed, found or set under an object, an altar gone from under one: the same thing is still on top, so the
   map itself has not changed, but what it is drawn over has. */
static unsigned long g_under_sent = 0;
static unsigned long
under_sum(void)
{
    unsigned long sum = 0;
    int x, y;

    if (!u.uswallow)
        for (y = 0; y < ROWNO; y++)
            for (x = 1; x < COLNO; x++)
                sum = (sum * 31 + (unsigned long) under_glyph(x, y)) & 0xffffffffUL;
    return sum;
}
static void
note_under(void)
{
    if (!g_map_dirty && under_sum() != g_under_sent) g_map_dirty = 1;
}

/* MAP_FRAME "built" (protocol/buildings.md): the buildings on the squares the
 * map shows, as they stand and not as far as they have been seen.
 *   "walls": 21 rows of 80 characters, '.' or a base-32 digit;
 *   "size":  the walls of the whole level, and those that are not straight;
 *   "under": [x,y,glyph], the ground below what covers a square. */
static int
wh_built_json(char *buf, int len)
{
    static const char dig[] = "0123456789abcdefghijklmnopqrstuv";
    static signed char arms[ROWNO][COLNO];
    int x, y, i, j, pos = 0, nwall = 0, nnode = 0, n = 0;

#define wh_node(a) ((a) > 0 && (a) != 5 && (a) != 10)
    for (y = 0; y < ROWNO; y++)
        for (x = 0; x < COLNO; x++) {
            int a = isok(x, y) ? wh_wall_arms(x, y) : -1;

            arms[y][x] = (signed char) a;
            if (a >= 0) {
                nwall++;
                if (!a || wh_node(a))
                    nnode++;
            }
        }
    pos += snprintf(buf + pos, len - pos, ",\"built\":{\"v\":1,\"size\":[%d,%d],\"walls\":[", nwall, nnode);
    for (y = 0; y < ROWNO; y++) {
        char row[COLNO + 1];

        for (x = 0; x < COLNO; x++) {
            int glyph = g_map[y][x].glyph, a = -1;

            row[x] = '.';
            if (glyph == NO_GLYPH || !isok(x, y) || glyph == cmap_to_glyph(S_stone)
                || !(levl[x][y].seenv || wh_fullmap || (x == u.ux && y == u.uy)))
                continue;
            if ((a = arms[y][x]) < 0) {
                a = wh_door_arms(x, y);
            } else {
                /* a corner or junction right beside: no room for a tower */
                for (j = max(0, y - 1); j <= min(ROWNO - 1, y + 1) && a < 16; j++)
                    for (i = max(0, x - 1); i <= min(COLNO - 1, x + 1) && a < 16; i++)
                        if ((i != x || j != y) && wh_node(arms[j][i]))
                            a |= 16;
            }
            if (a >= 0)
                row[x] = dig[a];
        }
        row[COLNO] = '\0';
        pos += snprintf(buf + pos, len - pos, "%s\"%s\"", y ? "," : "", row);
    }
#undef wh_node
    pos += snprintf(buf + pos, len - pos, "],\"under\":[");
    if (!u.uswallow)
        for (y = 0; y < ROWNO; y++)
            for (x = 1; x < COLNO; x++) {
                int under = under_glyph(x, y);

                if (under == NO_GLYPH)
                    continue;
                if (len - pos < 40)
                    break;
                pos += snprintf(buf + pos, len - pos, "%s[%d,%d,%d]", n++ ? "," : "", x, y, under);
            }
    pos += snprintf(buf + pos, len - pos, "]}");
    return pos;
}

/* M2: Emit map frame with all glyphs
 * If force is TRUE, emit even if map isn't dirty (for cursor-only updates)
 */
static void
emit_map_frame_ex(int force)
{
    int y, x;
    
    flush_ray();
    flush_missile();
    flush_moves();
    if (!g_map_dirty && !force) return;
    g_mons_sent = mons_hp_sum();
    g_under_sent = under_sum();
    
    /* Build JSON for map frame with full cell data (char, color, special) */
    /* Format: {"width":80,"height":21,"cursor":{"x":X,"y":Y},"cells":[{"x":X,"y":Y,"glyph":N,"ch":"C","color":N,"special":N},...]} */
    char buf[131072];  /* Larger buffer for full cell data */
    int pos = 0;

    /* Branch identity for the current level.  NetHack keeps walls as the same
     * cmap glyph everywhere and swaps in alternate wall tiles per branch via
     * substitute_tiles() (see win/share/tilemap.c).  The headless port sends
     * the branch so the client can perform the equivalent tile substitution. */
    const char *branch = "main";
    if (In_sokoban(&u.uz))      branch = "sokoban";
    else if (In_mines(&u.uz))   branch = "mines";
    else if (Is_knox(&u.uz))    branch = "knox";
    else if (In_hell(&u.uz))    branch = "gehennom";

    pos += snprintf(buf + pos, sizeof(buf) - pos,
                    "{\"width\":%d,\"height\":%d,\"branch\":\"%s\",\"cursor\":{\"x\":%d,\"y\":%d},"
                    "\"hero\":{\"x\":%d,\"y\":%d},\"cells\":[",
                    MAP_COLS, MAP_ROWS, branch, g_cursor_x, g_cursor_y,
                    /* #35: the hero's square (the cursor moves for questions;
                       other '@' are humans) */
                    u.ux, u.uy);
    
    /* Emit cells with mapglyph conversion */
    int first = 1;
    for (y = 0; y < MAP_ROWS; y++) {
        for (x = 0; x < MAP_COLS; x++) {
            int glyph = g_map[y][x].glyph;
            
            /* Skip uninitialized cells (like Win32 does) */
            if (glyph == NO_GLYPH) {
                continue;
            }
            
            int ochar = ' ';
            int ocolor = 7;  /* Default to gray */
            unsigned ospecial = 0;
            
            /* Use mapglyph() to convert glyph to character/color/special */
            /* This is the same function TTY port uses for display */
            /* TTY always calls mapglyph - we should too */
            mapglyph(glyph, &ochar, &ocolor, &ospecial, x, y, 0);
            
            if (!first) {
                pos += snprintf(buf + pos, sizeof(buf) - pos, ",");
            }
            first = 0;
            
            /* Emit cell with char, color, special flags */
            /* Escape special characters in JSON */
            char ch_escaped[8];
            if (ochar == '"') {
                strcpy(ch_escaped, "\\\"");
            } else if (ochar == '\\') {
                strcpy(ch_escaped, "\\\\");
            } else if (ochar < 32 || ochar > 126) {
                /* Non-printable - use space */
                ch_escaped[0] = ' ';
                ch_escaped[1] = '\0';
            } else {
                ch_escaped[0] = (char)ochar;
                ch_escaped[1] = '\0';
            }
            
            pos += snprintf(buf + pos, sizeof(buf) - pos,
                            "{\"x\":%d,\"y\":%d,\"glyph\":%d,\"ch\":\"%s\",\"color\":%d,\"special\":%u}",
                            x, y, glyph, ch_escaped, ocolor, ospecial);
        }
    }
    
    pos += snprintf(buf + pos, sizeof(buf) - pos, "]");

    /* Hit points of the monsters the hero can see that have taken damage
     * ("mons":[{"x","y","hp","max","id"}]; id: the monster's m_id, so the
     * client can follow one monster from square to square).  The client draws a thin health bar
     * over a monster once it has been hurt and floats the damage dealt
     * (hp difference between frames).  Unhurt monsters are left out, and
     * nothing is sent while hallucinating (the hero cannot tell them apart). */
    pos += snprintf(buf + pos, sizeof(buf) - pos, ",\"mons\":[");
    first = 1;
    if (!Hallucination) {
        for (y = 0; y < MAP_ROWS; y++) {
            for (x = 1; x < MAP_COLS && x < COLNO; x++) {
                struct monst *mtmp;
                if (!glyph_is_monster(g_map[y][x].glyph) || !isok(x, y)) continue;
                mtmp = m_at(x, y);
                if (!mtmp || DEADMONSTER(mtmp) || !canspotmon(mtmp)) continue;
                if (mtmp->mhp >= mtmp->mhpmax || mtmp->mhpmax <= 0) continue;
                if (sizeof(buf) - pos < 64) break;
                pos += snprintf(buf + pos, sizeof(buf) - pos,
                                "%s{\"x\":%d,\"y\":%d,\"hp\":%d,\"max\":%d,\"id\":%u}",
                                first ? "" : ",", x, y, mtmp->mhp, mtmp->mhpmax,
                                mtmp->m_id);
                first = 0;
            }
        }
    }
    pos += snprintf(buf + pos, sizeof(buf) - pos, "]");

    /* Deaths the hero saw since the last frame, and the peaceful monsters in
       sight (whnote.h, wh_mon_died): the client plays a kill only for a
       death the engine reports, and colours what the hero can attack. */
    {
        int k;
        struct monst *mtmp;

        pos += snprintf(buf + pos, sizeof(buf) - pos, ",\"died\":[");
        for (k = 0; k < g_ndied && sizeof(buf) - pos > 64; k++)
            pos += snprintf(buf + pos, sizeof(buf) - pos, "%s{\"id\":%u,\"x\":%d,\"y\":%d,\"you\":%d}",
                            k ? "," : "", g_died[k].id, g_died[k].x, g_died[k].y, g_died[k].you);
        g_ndied = 0;
        pos += snprintf(buf + pos, sizeof(buf) - pos, "],\"peace\":[");
        first = 1;
        if (!Hallucination)
            for (mtmp = fmon; mtmp; mtmp = mtmp->nmon) {
                if (DEADMONSTER(mtmp) || !mtmp->mpeaceful || mtmp->mtame || !isok(mtmp->mx, mtmp->my)) continue;
                if (!canspotmon(mtmp) || !glyph_is_monster(glyph_at(mtmp->mx, mtmp->my))) continue;
                if (sizeof(buf) - pos < 32) break;
                pos += snprintf(buf + pos, sizeof(buf) - pos, "%s[%d,%d]", first ? "" : ",", mtmp->mx, mtmp->my);
                first = 0;
            }
        pos += snprintf(buf + pos, sizeof(buf) - pos, "]");
    }

    /* What the client's lighting needs (collvey/webhack-engine#72):
     *   "seen": per row, 80 bits in hex: the squares in sight now (cansee);
     *   "lit":  the same shape: a square in sight is lit now (the room's own
     *           light or a light source reaching it); a square seen before
     *           is as the hero remembers it; a square never seen is 0;
     *   "src":  the light sources the hero knows of (light.c).
     * Nothing here shows more than the map does: a square never seen has no
     * bit in either. */
    if (sizeof(buf) - pos > 4096) {
        static const char hex[] = "0123456789abcdef";
        int pass, sight = !(u.uswallow || Blind);

        pos += snprintf(buf + pos, sizeof(buf) - pos, ",\"light\":{");
        for (pass = 0; pass < 2; pass++) {
            pos += snprintf(buf + pos, sizeof(buf) - pos, "%s\"%s\":[", pass ? "," : "", pass ? "lit" : "seen");
            for (y = 0; y < MAP_ROWS && y < ROWNO; y++) {
                char row[COLNO / 4 + 2];
                int nib = 0, bits = 0, len = 0;

                for (x = 0; x < COLNO; x++) {
                    int on = 0;

                    if (wh_fullmap && isok(x, y) && x > 0) {
                        /* #debug full map vision: every square is shown
                           as seen and lit */
                        on = 1;
                    } else if (isok(x, y)) {
                        int insight = sight && cansee(x, y);

                        if (!pass)
                            on = insight;
                        else if (insight)
                            on = levl[x][y].lit || templit(x, y);
                        else if (levl[x][y].seenv)
                            on = levl[x][y].waslit;
                    }
                    nib = (nib << 1) | (on ? 1 : 0);
                    if (++bits == 4) {
                        row[len++] = hex[nib];
                        nib = bits = 0;
                    }
                }
                row[len] = '\0';
                pos += snprintf(buf + pos, sizeof(buf) - pos, "%s\"%s\"", y ? "," : "", row);
            }
            pos += snprintf(buf + pos, sizeof(buf) - pos, "]");
        }
        pos += snprintf(buf + pos, sizeof(buf) - pos, ",\"src\":[");
        pos += wh_light_sources_json(buf + pos, (int) (sizeof(buf) - pos) - 8);
        pos += snprintf(buf + pos, sizeof(buf) - pos, "]}");
    }
    if (sizeof(buf) - pos > 2048)
        pos += wh_level_info_json(buf + pos, (int) (sizeof(buf) - pos) - 8);
    if (sizeof(buf) - pos > 8192)
        pos += wh_built_json(buf + pos, (int) (sizeof(buf) - pos) - 8);
    pos += snprintf(buf + pos, sizeof(buf) - pos, "}");

    emit_event("MAP_FRAME", buf);
    g_map_dirty = 0;
    
    /* Clear dirty flags */
    for (y = 0; y < MAP_ROWS; y++) {
        for (x = 0; x < MAP_COLS; x++) {
            g_map[y][x].dirty = 0;
        }
    }
}

/* Wrapper for backward compatibility */
static void
emit_map_frame(void)
{
    emit_map_frame_ex(0);
}

/* ========================================================================
 * INPUT: BLOCKING REQUESTS
 * ======================================================================== */

static int
parse_json_field_str(const char *json, const char *field, char *out, size_t outsz)
{
    out[0] = '\0';
    char pattern[128];
    snprintf(pattern, sizeof(pattern), "\"%s\"", field);
    const char *p = strstr(json, pattern);
    if (!p) return 0;
    
    p = strchr(p, ':');
    if (!p) return 0;
    p++;
    while (*p && isspace((unsigned char)*p)) p++;
    if (*p != '"') return 0;
    p++;
    
    size_t i = 0;
    while (*p && *p != '"' && i + 1 < outsz) {
        /* Simple unescape */
        if (*p == '\\' && *(p+1)) {
            p++;
            if (*p == 'n') out[i++] = '\n';
            else if (*p == 'r') out[i++] = '\r';
            else if (*p == 't') out[i++] = '\t';
            else if (*p == 'u' && isxdigit((unsigned char)*(p+1)) && 
                     isxdigit((unsigned char)*(p+2)) && 
                     isxdigit((unsigned char)*(p+3)) && 
                     isxdigit((unsigned char)*(p+4))) {
                /* Handle \uXXXX Unicode escape */
                char hex[5];
                hex[0] = *(++p);
                hex[1] = *(++p);
                hex[2] = *(++p);
                hex[3] = *(++p);
                hex[4] = '\0';
                unsigned int codepoint = (unsigned int)strtol(hex, NULL, 16);
                /* Handle extended ASCII range (0-255) for meta keys */
                if (codepoint < 256) {
                    out[i++] = (char)codepoint;
                }
                p++;
            }
            else out[i++] = *p;
            p++;
        } else {
            out[i++] = *p++;
        }
    }
    out[i] = '\0';
    return 1;
}

static int
parse_json_field_int(const char *json, const char *field)
{
    char pattern[128];
    snprintf(pattern, sizeof(pattern), "\"%s\"", field);
    const char *p = strstr(json, pattern);
    if (!p) return -1;
    
    p = strchr(p, ':');
    if (!p) return -1;
    p++;
    while (*p && isspace((unsigned char)*p)) p++;
    
    int val = 0, neg = 0;
    if (*p == '-') { neg = 1; p++; }
    while (*p && isdigit((unsigned char)*p)) {
        val = val * 10 + (*p - '0');
        p++;
    }
    return neg ? -val : val;
}

/* External function from headless_lib.js - uses Asyncify to wait for stdin line */
extern char *headless_read_line_blocking(void);

static void
send_request(const char *kind, int req_id, const char *json_data, char *response_buf, size_t bufsz)
{
    long ts = now_ms();
    if (!g_out) g_out = stdout;
    
    // fprintf(stderr, "[headless] send_request: EMITTING REQ kind=%s id=%d\n", kind, req_id);
    
    /* Emit REQ */
    /* a beam or a missile drawn before this question goes first: the
       question may be the last thing of the turn ("Die?") */
    flush_ray();
    flush_missile();
    if (json_data && *json_data) {
        fprintf(g_out, "{\"v\":1,\"type\":\"REQ\",\"kind\":\"%s\",\"id\":%d,\"ts\":%ld,\"data\":%s}\n",
                kind, req_id, ts, json_data);
    } else {
        fprintf(g_out, "{\"v\":1,\"type\":\"REQ\",\"kind\":\"%s\",\"id\":%d,\"ts\":%ld}\n",
                kind, req_id, ts);
    }
    fflush(g_out);
    
    // fprintf(stderr, "[headless] send_request: WAITING for RESP with corr=%d\n", req_id);
    
    /* Block waiting for RESP with matching corr */
    response_buf[0] = '\0';
    
    /* In WASM environment, use Asyncify-aware line reading */
    /* This blocks C execution until JavaScript provides the RESP line */
#ifdef __EMSCRIPTEN__
    while (1) {
        char *line = headless_read_line_blocking();
        if (!line) {
            /* Fall back to regular fgets for compatibility */
            if (!fgets(response_buf, bufsz, stdin)) {
                return;
            }
        } else {
            /* Copy line to response buffer */
            strncpy(response_buf, line, bufsz - 1);
            response_buf[bufsz - 1] = '\0';
            free(line);  /* headless_read_line_blocking allocates with malloc */
        }
        
        int corr = parse_json_field_int(response_buf, "corr");
        if (corr == req_id) {
            return;
        }
    }
#else
    /* Non-WASM: use regular blocking fgets */
    while (fgets(response_buf, bufsz, stdin)) {
        int corr = parse_json_field_int(response_buf, "corr");
        if (corr == req_id) {
            return;
        }
    }
#endif
}

/* ========================================================================
 * WINDOW PORT API: INITIALIZATION
 * ======================================================================== */

static void
headless_init_nhwindows(int *argcp, char **argv)
{
    int x, y;
    char debug_buf[512];
    
    g_out = stdout;
    g_initialized = 1;
    
    /* Mark window system as initialized so yn() prompts work */
    iflags.window_inited = 1;
    
    /* Initialize display symbols early (before initoptions is called)
     * This ensures mapglyph() works correctly when first map is drawn.
     * Normally init_symbols() is called later in initoptions(), but
     * we need it ready for early map rendering.
     */
    init_symbols();
    
    /* M2: Initialize map buffer - use NO_GLYPH like Win32 does */
    for (y = 0; y < MAP_ROWS; y++) {
        for (x = 0; x < MAP_COLS; x++) {
            g_map[y][x].glyph = NO_GLYPH;
            g_map[y][x].bkglyph = NO_GLYPH;
            g_map[y][x].dirty = 0;
        }
    }
    g_cursor_x = 0;
    g_cursor_y = 0;
    g_map_dirty = 0;
    
    /* Emit startup event with debug info */
    snprintf(debug_buf, sizeof(debug_buf), 
             "{\"engine\":\"EasyNetHack\",\"version\":\"3.6.7-headless\","
             "\"debug\":{\"num_pad\":%d,\"cmd_num_pad\":%d,\"dirchars\":\"%s\"}}",
             iflags.num_pad, Cmd.num_pad, Cmd.dirchars ? Cmd.dirchars : "null");
    emit_event("INIT", debug_buf);
}

#ifdef __EMSCRIPTEN__
/* Apply character options from JavaScript character creation UI
 * Called from main_wasm.c before player_selection()
 * Returns 1 if options were applied, 0 if not available */
EMSCRIPTEN_KEEPALIVE
int apply_character_options_from_js(void)
{
#ifdef WH_NATIVE_TEST
    /* test/native: the options come from the environment (native_lib.c) */
    extern int wh_native_character_options(void);

    return wh_native_character_options();
#endif
    /* Check if character options exist */
    int has_options = EM_ASM_INT({
        if (typeof Module.characterOptions !== "undefined" && 
            Module.characterOptions) {
            return 1;
        }
        return 0;
    });
    
    if (!has_options) {
        return 0;
    }
    
    /* Read individual character option fields */
    char *name = (char*)EM_ASM_INT({
        if (!Module.characterOptions.name) return 0;
        var nameLen = lengthBytesUTF8(Module.characterOptions.name) + 1;
        var namePtr = _malloc(nameLen);
        stringToUTF8(Module.characterOptions.name, namePtr, nameLen);
        return namePtr;
    });
    
    /* Get role string and map to index */
    char *roleStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.role) return 0;
        var s = Module.characterOptions.role.toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });
    
    char *raceStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.race) return 0;
        var s = Module.characterOptions.race.toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });
    
    char *genderStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.gender) return 0;
        var s = Module.characterOptions.gender.toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });
    
    char *alignStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.alignment) return 0;
        var s = Module.characterOptions.alignment.toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });
    
    /* Read game mode ("first-time" or "classic") */
    char *gameModeStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.gameMode) return 0;
        var s = Module.characterOptions.gameMode.toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });

    /* Read play mode ("normal" or "explore") */
    char *playModeStr = (char*)EM_ASM_INT({
        if (!Module.characterOptions.playMode) return 0;
        var s = String(Module.characterOptions.playMode).toLowerCase();
        var len = lengthBytesUTF8(s) + 1;
        var ptr = _malloc(len);
        stringToUTF8(s, ptr, len);
        return ptr;
    });

    /* Apply name */
    if (name && *name) {
        strncpy(plname, name, PL_NSIZ - 1);
        plname[PL_NSIZ - 1] = '\0';
        trim_cut_char(plname);
        free(name);
    }
    
    /* Map role/race/gender/alignment strings to indices using NetHack's own
     * lookups (role.c), so the indices can never drift from the engine's
     * tables. A hard-coded alphabetical table previously swapped Rogue (7)
     * and Ranger (8). Unrecognized strings return ROLE_NONE and leave the
     * current value alone; headless_player_selection() turns any remaining
     * ROLE_NONE into ROLE_RANDOM. */
    if (roleStr) {
        int idx = str2role(roleStr);
        if (idx != ROLE_NONE)
            flags.initrole = idx;
        free(roleStr);
    }

    if (raceStr) {
        int idx = str2race(raceStr);
        if (idx != ROLE_NONE)
            flags.initrace = idx;
        free(raceStr);
    }

    if (genderStr) {
        int idx = str2gend(genderStr);
        if (idx != ROLE_NONE) {
            flags.initgend = idx;
            if (idx >= 0)
                flags.female = (idx == 1);
        }
        free(genderStr);
    }

    if (alignStr) {
        int idx = str2align(alignStr);
        if (idx != ROLE_NONE)
            flags.initalign = idx;
        free(alignStr);
    }

    /* Set beginner flag based on game mode
     * first-time: beginner = 1 (gives +5000 gold and magic whistle)
     * classic: beginner = 0 (standard NetHack experience) */
    if (gameModeStr) {
        if (strcmp(gameModeStr, "first-time") == 0) {
            flags.beginner = 1;
        } else if (strcmp(gameModeStr, "classic") == 0) {
            flags.beginner = 0;
        }
        free(gameModeStr);
    }

    /* Zen conduct: characterOptions.blind starts the game with the "blind"
     * option, the hero permanently blind (the xlogfile's achieve bit 12). */
    u.uroleplay.blind = EM_ASM_INT({
        return Module.characterOptions.blind ? 1 : 0;
    }) ? TRUE : FALSE;

    /* characterOptions.vanillaMaps: levels as the original makes them, the
     * way to the stairs may be hidden (whexplore.c). Saved with the game. */
    wh_vanilla_maps = EM_ASM_INT({
        return Module.characterOptions.vanillaMaps ? 1 : 0;
    }) ? TRUE : FALSE;

    /* Play mode: "explore" starts the game in non-scoring explore
     * (discovery) mode, subject to the same sysconf EXPLORERS check as
     * #exploremode. Debug (wizard) mode is never granted from here. */
    if (playModeStr) {
        if (strcmp(playModeStr, "explore") == 0) {
            if (sysopt.explorers && sysopt.explorers[0]
                && check_user_string(sysopt.explorers))
                wizard = FALSE, discover = TRUE;
        } else if (strcmp(playModeStr, "normal") == 0) {
            wizard = FALSE, discover = FALSE;
        }
        free(playModeStr);
    }

    /* A tutorial game (whtutorial.h; collvey/webhack-engine#45): the hero
       just created, an empty pack, the two tutorial levels. */
    if (EM_ASM_INT({ return Module.characterOptions.tutorial ? 1 : 0; }))
        wh_tutorial = TRUE;

    return 1;
}
#endif

static void
headless_player_selection(void)
{
    /* Set up default character if not already specified
     * This is needed for headless/WASM builds where interactive
     * character selection is not available */
    
    /* Use ROLE_RANDOM to trigger automatic selection ONLY if not already set */
    if (flags.initrole == ROLE_NONE) {
        flags.initrole = ROLE_RANDOM;
    }
    if (flags.initrace == ROLE_NONE) {
        flags.initrace = ROLE_RANDOM;
    }
    if (flags.initgend == ROLE_NONE) {
        flags.initgend = ROLE_RANDOM;
    }
    if (flags.initalign == ROLE_NONE) {
        flags.initalign = ROLE_RANDOM;
    }
    
    /* Call rigid_role_checks() to finalize character selection
     * This picks random values for any ROLE_RANDOM settings */
    rigid_role_checks();
}

static void
headless_askname(void)
{
    /* Will use getlin in M1 */
    /* For now, use a default */
    strcpy(plname, "Headless");
}

static void
headless_get_nh_event(void)
{
    /* Input handling - for M1, this is stub */
    /* M2+ will handle key events */
}

static void
headless_exit_nhwindows(const char *str)
{
    if (str) {
        emit_message(str, "normal");
    }
    
#ifdef __EMSCRIPTEN__
    /* CRITICAL FIX: Sync filesystem to IndexedDB after save completes
     * This ensures saves persist across page reloads.
     * The game has already written save files to /nethack_data/
     * Now we sync that directory to browser's IndexedDB storage.
     */
    extern void wasm_sync_saves(void);  /* Defined in main_wasm.c */
    wasm_sync_saves();
#endif
    
    emit_event("EXIT", NULL);
    g_initialized = 0;
}

static void
headless_suspend_nhwindows(const char *str)
{
    if (str) {
        emit_message(str, "normal");
    }
}

static void
headless_resume_nhwindows(void)
{
    /* no-op */
}

/* ========================================================================
 * WINDOW PORT API: WINDOW MANAGEMENT
 * ======================================================================== */

static winid
headless_create_nhwindow(int type)
{
    /* For M1: just return dummy window IDs */
    /* M2+ will track actual windows */
    static winid next_win = 1;
    return next_win++;
}

static void
headless_clear_nhwindow(winid window)
{
    /* This ensures old floor data is cleared when entering new levels */
    if (window == WIN_MAP) {
        int x, y;
        for (y = 0; y < MAP_ROWS; y++) {
            for (x = 0; x < MAP_COLS; x++) {
                g_map[y][x].glyph = NO_GLYPH;
                g_map[y][x].bkglyph = NO_GLYPH;
                g_map[y][x].dirty = 1;  /* Mark as dirty to emit in next frame */
            }
        }
        g_map_dirty = 1;
        /* Note: Don't emit immediately - wait for curs() or mark_synch() */
        /* NetHack will redraw the new level after clearing */
    }
    /* Other window types: no-op for now */
}

static void
headless_display_nhwindow(winid window, BOOLEAN_P blocking)
{
    /* no-op for M1 */
    (void)window;
    (void)blocking;
}

static void
headless_destroy_nhwindow(winid window)
{
    /* no-op for M1 */
}

/* Track if cursor position changed - used to emit frame before input */
static int g_cursor_dirty = 0;

static void
headless_curs(winid window, int x, int y)
{
    /* Win32-style: Just store cursor position and mark dirty.
     * Do NOT emit immediately - wait until nhgetch() before blocking for input.
     * This batches multiple curs() calls (e.g., far look mode calls curs 3x)
     * into a single MAP_FRAME emission. */
    if (g_cursor_x != x || g_cursor_y != y) {
        g_cursor_dirty = 1;
    }
    g_cursor_x = x;
    g_cursor_y = y;
}

/* Text windows (protocol/text-pages.md) */
static winid g_brief_win = -1; /* its lines are ordinary messages */
static winid g_gap_win = -1;   /* its last line was an empty one */

void
wh_brief_window(winid window)
{
    g_brief_win = window;
}

static void
headless_putstr(winid window, int attr, const char *text)
{
    /* For M1: emit MESSAGE event for WIN_MESSAGE window */
    /* TODO M2+: Handle other window types */
    if (text && *text) {
        /* Determine style based on attr */
        const char *style = "normal";
        if (attr & ATR_BOLD) style = "bold";
        else if (attr & ATR_INVERSE) style = "inverse";

        if (window == WIN_MESSAGE) {
            /* the question a following getpos() answers (GETPOS.prompt) */
            strncpy(g_last_message, text, sizeof g_last_message - 1);
            g_last_message[sizeof g_last_message - 1] = '\0';
        }
        if (window == WIN_MESSAGE || window == g_brief_win)
            emit_message_id(text, style, window == WIN_MESSAGE ? pline_msgid : (const char *) 0);
        else
            emit_message_page(text, style, (const char *) 0, (int) window,
                              window == g_gap_win);
        g_gap_win = -1;
    } else if (window != WIN_MESSAGE) {
        g_gap_win = window;
    }
}

static void
headless_display_file(const char *filename, BOOLEAN_P must_exist)
{
    /* M5: handle file display */
    /* For now, emit as message */
    char buf[512];
    snprintf(buf, sizeof(buf), "[FILE: %s]", filename);
    emit_message(buf, "normal");
}

/* ========================================================================
 * WINDOW PORT API: MAP (M2 implementation)
 * ======================================================================== */

static void
headless_print_glyph(winid window, XCHAR_P x, XCHAR_P y, int glyph, int bkglyph)
{
    /* Bounds check */
    if (x < 0 || x >= MAP_COLS || y < 0 || y >= MAP_ROWS) {
        fprintf(stderr, "[headless] print_glyph: OUT OF BOUNDS x=%d y=%d\n", (int)x, (int)y);
        return;
    }
    
    note_ray_glyph(x, y, glyph);

    /* Update map buffer */
    g_map[y][x].glyph = glyph;
    g_map[y][x].bkglyph = bkglyph;
    g_map[y][x].dirty = 1;
    g_map_dirty = 1;
    
    /* Don't emit immediately - wait for curs() or mark_synch() */
}

static void
headless_raw_print(const char *str)
{
    /* Raw print: used for early messages before window system is ready */
    if (str && *str) {
        emit_message(str, "normal");
    }
}

static void
headless_raw_print_bold(const char *str)
{
    /* Raw print bold: early messages with emphasis */
    if (str && *str) {
        emit_message(str, "bold");
    }
}

#ifdef __EMSCRIPTEN__
/* Declare the JS library function (BrowserHack pattern) */
extern int headless_wait_for_input_blocking(void);

/* WebHack-Steam#35: the keycode that announces an ACTION; its JSON is
   fetched with headless_take_action_json() */
#define WH_ACTION_KEYCODE 65536
extern char *headless_take_action_json(void);
/* LOOKAT (#35): keycode 65537 announces a query; JSON via headless_take_lookat_json() */
#define WH_LOOKAT_KEYCODE 65537
extern char *headless_take_lookat_json(void);

/* whdebug.c: what the debug command line has switched on, for the
   interface to show and to keep with the save slot */
void
headless_debug_state(const char *json)
{
    emit_event("DEBUG", json);
}

/* whinteract.c: #enhance was given and the interface has a panel for it */
void
headless_skills(const char *json)
{
    emit_event("SKILLS", json);
}

/* and the same for ^X and the hero's page */
void
headless_hero(const char *json)
{
    emit_event("HERO", json);
}

/* Each time the engine waits for a command: what the hero can interact
   with, for the interface (INTERACT). */
static void
emit_interact_if_command(void)
{
    if (program_state.in_moveloop && iflags.in_parse && !program_state.gameover) {
        char *o = wh_objects_json_if_changed();
        char *j;

        if (o) { /* WebHack-Steam#189: before the INTERACT that may name them */
            emit_event("OBJECTS", o);
            free(o);
        }
        o = wh_names_json_if_changed();
        if (o) { /* WebHack-Steam#196: the game's own names, for the codex */
            emit_event("NAMES", o);
            free(o);
        }
        /* the answer to the last step of auto-explore, before INTERACT:
           the interface may ask for the next step once that is there */
        o = wh_explore_json();
        if (o) {
            emit_event("EXPLORE", o);
            free(o);
        }
        o = wh_travel_json(); /* protocol/travel.md */
        if (o) {
            emit_event("TRAVEL", o);
            free(o);
        }
        o = wh_demo_json(); /* protocol/demo.md */
        if (o) {
            emit_event("DEMO", o);
            free(o);
        }
        j = wh_interact_json();
        if (j) {
            emit_event("INTERACT", j);
            free(j);
        }
    }
}

/* WASM version: Call library function that uses Asyncify.handleSleep */
static int
headless_getkey(void)
{
    /* Win32-style: Flush pending map/cursor updates before blocking for input.
     * This is where mswin_map_update() is called in Win32's mswin_main_loop().
     * By emitting here, we batch all curs()/print_glyph() calls into one frame. */
    /* a beam or a missile that changed nothing on the map has no frame
       to go before: send it now */
    flush_ray();
    flush_missile();
    note_mons_hp();
    note_under();
    if (g_map_dirty) {
        emit_map_frame();
        g_cursor_dirty = 0;
    } else if (g_cursor_dirty) {
        emit_map_frame_ex(1);  /* Force emit for cursor-only update */
        g_cursor_dirty = 0;
    }
    
    emit_interact_if_command();
    wh_progress_emit();

    /* Call the library function - it handles Asyncify internally */
    int keycode = headless_wait_for_input_blocking();

    /* LOOKAT queries are answered in place; the wait goes on */
    while (keycode == WH_LOOKAT_KEYCODE) {
        char *q = headless_take_lookat_json();
        /* the same channel carries the damage estimate's queries
           (collvey/webhack-engine#62): {"q":"estimate",...} */
        boolean estimate = (q && strstr(q, "\"q\":\"estimate\"")) ? TRUE : FALSE;
        /* and those for the maps of other levels (protocol/level-maps.md) */
        boolean levels = (q && strstr(q, "\"q\":\"levels\"")) ? TRUE : FALSE;
        boolean levelmap = (q && strstr(q, "\"q\":\"levelmap\"")) ? TRUE : FALSE;
        /* and the skills panel's (protocol/skills.md) */
        boolean skills = (q && strstr(q, "\"q\":\"skills\"")) ? TRUE : FALSE;
        /* and the hero's page (protocol/hero.md) */
        boolean herop = (q && strstr(q, "\"q\":\"hero\"")) ? TRUE : FALSE;
        char *a = estimate ? wh_estimate_json(q)
                  : levels ? wh_levels_json()
                  : levelmap ? wh_level_map_json(q)
                  : skills ? wh_skills_json(FALSE)
                  : herop ? wh_hero_json(FALSE)
                  : wh_lookat_json(q);

        if (a) {
            emit_event(estimate ? "ESTIMATE" : levels ? "LEVELS"
                       : levelmap ? "LEVEL_MAP"
                       : skills ? "SKILLS"
                       : herop ? "HERO" : "LOOKAT", a);
            free(a);
        }
        if (q)
            free(q);
        keycode = headless_wait_for_input_blocking();
    }
    return keycode;
}

static int
headless_nhgetch(void)
{
    int keycode = headless_getkey();

    /* WebHack#18: a map click only answers getpos (nh_poskey); a stray one
       reaching a plain key read (a late tap) is dropped, not misread as a key */
    while (WH_IS_CLICK_KEYCODE(keycode))
        keycode = headless_getkey();

    if (keycode == WH_ACTION_KEYCODE) {
        /* an ACTION while the engine is not reading a command: drop it */
        char *j = headless_take_action_json();
        if (j)
            free(j);
        return '\033';
    }
    return keycode;
}
#else
/* Native version: Use fgets() which blocks normally on OS pipe */
static int
headless_nhgetch(void)
{
    /* M2: Handle key input from stdin */
    char response[16384];
    
    // fprintf(stderr, "[headless] nhgetch: waiting for INPUT...\n");
    
    /* Wait for INPUT event */
    while (1) {
        char *result = fgets(response, sizeof(response), stdin);
        
        if (!result) {
            fprintf(stderr, "[headless] nhgetch: EOF on stdin\n");
            return '\033'; /* ESC on EOF */
        }
        
        // fprintf(stderr, "[headless] nhgetch: received line: %.100s\n", response);
        
        char type_str[64];
        if (parse_json_field_str(response, "type", type_str, sizeof(type_str))) {
            if (strcmp(type_str, "INPUT") == 0) {
                /* Try keycode field first (for high-bit characters from JS/JSON) */
                int keycode = parse_json_field_int(response, "keycode");
                if (keycode >= 0 && keycode <= 255) {
                    // fprintf(stderr, "[headless] nhgetch: returning keycode %d\n", keycode);
                    return keycode;
                }
                
                /* Fallback to key string field (for Python tests and ASCII keys) */
                char key_str[16];
                if (parse_json_field_str(response, "key", key_str, sizeof(key_str))) {
                    if (key_str[0]) {
                        // fprintf(stderr, "[headless] nhgetch: returning key '%c' (0x%02x)\n", 
                        //         key_str[0], (unsigned char)key_str[0]);
                        return (int)key_str[0];
                    }
                }
            }
        }
        /* Ignore other events and continue loop */
        // fprintf(stderr, "[headless] nhgetch: ignoring non-INPUT event, continuing...\n");
    }
}
#endif

static int
headless_nh_poskey(int *x, int *y, int *mod)
{
    /* Keys, plus two kinds of clicks: a map tap while getpos() waits for a
       position (WebHack#18) and an ACTION (WebHack-Steam#35) */
#ifdef __EMSCRIPTEN__
    int ch = headless_getkey();

    for (;;) {
        if (WH_IS_CLICK_KEYCODE(ch)) {
            if (g_in_getpos) {
                /* a vanilla mouse click: getpos() takes <x,y> as picked */
                if (x) *x = WH_CLICK_KEYCODE_X(ch);
                if (y) *y = WH_CLICK_KEYCODE_Y(ch);
                if (mod) *mod = CLICK_1;
                return 0;
            }
            /* a late tap after the prompt ended: not a travel command */
        } else if (ch == WH_ACTION_KEYCODE && g_in_getpos) {
            /* an ACTION would answer getpos with the hero's square */
            char *j = headless_take_action_json();
            if (j)
                free(j);
        } else {
            break;
        }
        ch = headless_getkey();
    }

    if (ch == WH_ACTION_KEYCODE) {
        /* WebHack-Steam#35: an ACTION arrives as a click; click_to_cmd()
           turns it into the #whaction command */
        char *j = headless_take_action_json();

        wh_action_set_json(j);
        if (j)
            free(j);
        if (x) *x = u.ux;
        if (y) *y = u.uy;
        if (mod) *mod = WH_CLICK_ACTION;
        return 0;
    }
#else
    int ch = headless_nhgetch();
#endif

    if (x) *x = -1;
    if (y) *y = -1;
    if (mod) *mod = 0;

    return ch;
}

/* ========================================================================
 * WINDOW PORT API: PROMPTS (M1 implementation)
 * ======================================================================== */

char
headless_yn_function(const char *question, const char *choices, CHAR_P def)
{
    /* Generate PROMPT_YN request */
    int req_id = g_next_req_id++;
    
    // fprintf(stderr, "[headless] yn_function: ENTER req_id=%d question='%.50s' choices='%s' def='%c'\n",
    //         req_id, question, choices ? choices : "NULL", def);
    
    char escaped_q[4096];
    char escaped_choices[128];
    char escaped_def[16];
    
    json_escape(question, escaped_q, sizeof(escaped_q));
    
    /* Handle NULL choices (e.g., directional prompts) */
    if (choices) {
        json_escape(choices, escaped_choices, sizeof(escaped_choices));
    } else {
        escaped_choices[0] = '\0';
    }
    
    char def_str[2] = {def, '\0'};
    json_escape(def_str, escaped_def, sizeof(escaped_def));
    
    char req_data[8192];
    snprintf(req_data, sizeof(req_data), 
             "{\"q\":\"%s\",\"choices\":\"%s\",\"def\":\"%s\"}",
             escaped_q, escaped_choices, escaped_def);
    
    // fprintf(stderr, "[headless] yn_function: SENDING REQ req_id=%d\n", req_id);
    char response[16384];
    send_request("PROMPT_YN", req_id, req_data, response, sizeof(response));
    
    // fprintf(stderr, "[headless] yn_function: RECEIVED RESP req_id=%d response='%.100s'\n", 
    //         req_id, response);
    
    /* Parse response for "ch" field */
    char ch_str[16];
    if (parse_json_field_str(response, "ch", ch_str, sizeof(ch_str))) {
        if (ch_str[0]) {
            // fprintf(stderr, "[headless] yn_function: RETURNING ch='%c' (code=%d) req_id=%d\n",
            //         ch_str[0], (int)ch_str[0], req_id);
            return ch_str[0];
        }
    }
    
    /* Default on parse failure */
    fprintf(stderr, "[headless] yn_function: RETURNING DEFAULT '%c' req_id=%d\n", def, req_id);
    return def;
}

static void
headless_getlin(const char *prompt, char *buf)
{
    /* Generate GETLIN request */
    int req_id = g_next_req_id++;
    
    char escaped_prompt[4096];
    json_escape(prompt, escaped_prompt, sizeof(escaped_prompt));
    
    char req_data[8192];
    snprintf(req_data, sizeof(req_data), "{\"prompt\":\"%s\",\"def\":\"\"}", escaped_prompt);
    
    char response[16384];
    send_request("GETLIN", req_id, req_data, response, sizeof(response));
    
    /* Parse response for "text" field */
    if (!parse_json_field_str(response, "text", buf, BUFSZ)) {
        buf[0] = '\0';
    }
}

static int
headless_get_ext_cmd(void)
{
    /* M5: Win32-style extended command interface.
     * Directly enter text input mode with autocomplete support.
     * This allows accessing all commands including those without
     * keyboard accelerators (like #exploremode).
     */
    char buf[BUFSZ];
    int ret;
    
    /* Directly prompt for command name (like Win32) */
    headless_getlin(_("Extended command: "), buf);
    
    if (buf[0] == '\033' || buf[0] == '\0') {
        return -1;  /* Cancelled or empty */
    }
    
    /* Search for matching command (case-insensitive) */
    for (ret = 0; extcmdlist[ret].ef_txt != (char *)0; ret++) {
        if (!strcmpi(buf, extcmdlist[ret].ef_txt)) {
            return ret;  /* Found it! */
        }
    }
    
    /* No match found */
    pline(_("Unknown extended command '%s'."), buf);
    return -1;
}

/* ========================================================================
 * WINDOW PORT API: MENUS (M3 implementation)
 * ======================================================================== */

static void
headless_start_menu(winid window)
{
    /* Initialize menu state */
    g_menu.menu_id = g_next_menu_id++;
    g_menu.window = window;
    g_menu.item_count = 0;
    g_menu.prompt[0] = '\0';
    g_menu.how = PICK_ANY;
    g_menu.active = TRUE;
    g_menu.deferred = wh_presel_active();

    if (!g_menu.deferred)
        emit_menu_begin();
}

/* The object a menu entry stands for, for its "wt" field (collvey/WebHack-Steam#24).
 * Menus identify objects either by pointer (a_obj: pickup, loot, take-out) or by
 * inventory letter (a_char: the inventory and getobj lists). A pointer is only
 * trusted when it is found among the hero's inventory or the objects on the
 * hero's square, containers' contents included; fake objects match nothing. */
static struct obj *
menu_obj_in(struct obj *chain, const struct obj *want)
{
    struct obj *o, *found;

    for (o = chain; o; o = o->nobj) {
        if (o == want)
            return o;
        if (Has_contents(o) && (found = menu_obj_in(o->cobj, want)) != 0)
            return found;
    }
    return (struct obj *) 0;
}

static struct obj *
menu_obj(const ANY_P *identifier)
{
    struct obj *o;
    long v;

    if (!identifier || !identifier->a_obj)
        return (struct obj *) 0;
    if ((o = menu_obj_in(invent, identifier->a_obj)) != 0)
        return o;
    if (isok(u.ux, u.uy)
        && (o = menu_obj_in(level.objects[u.ux][u.uy], identifier->a_obj)) != 0)
        return o;
    /* An inventory letter: set with zeroany then a_char, so a_long holds it. */
    v = identifier->a_long;
    if (v > 0 && v < 128 && (letter((char) v) || v == GOLD_SYM))
        for (o = invent; o; o = o->nobj)
            if (o->invlet == (char) v)
                return o;
    return (struct obj *) 0;
}

/* MENU_BEGIN / MENU_ITEM / MENU_END, from the stored menu (so a deferred
   menu can be shown after all) */
static void
emit_menu_begin(void)
{
    char buf[256];
    snprintf(buf, sizeof(buf), "{\"id\":%d,\"window\":%d}",
             g_menu.menu_id, g_menu.window);
    emit_event("MENU_BEGIN", buf);
}

/* What the hero knows of an object, for the marks on its slot (protocol/items.md).
   Its name does not say it: "uncursed" is left out of the name of a thing whose
   enchantment or charges are known (the option implicit_uncursed), and holy
   water is not called blessed. Nothing here is more than doname() goes by. */
static void
item_facts(struct obj *o, char *buf, int size)
{
    buf[0] = '\0';
    if (Hallucination)
        return;
    /* a priest sees it (xname() marks it known as soon as the thing is seen) */
    if (o->oclass != COIN_CLASS
        && (o->bknown || (Role_if(PM_PRIEST) && !Blind && o->dknown)))
        snprintf(eos(buf), size - strlen(buf), ",\"buc\":\"%s\"",
                 o->cursed ? "cursed" : o->blessed ? "blessed" : "uncursed");
    if (o->known && objects[o->otyp].oc_charged
        && (o->oclass == WEAPON_CLASS || is_weptool(o)
            || o->oclass == ARMOR_CLASS || o->oclass == RING_CLASS))
        snprintf(eos(buf), size - strlen(buf), ",\"spe\":%d", o->spe);
    if (o->lamplit)
        snprintf(eos(buf), size - strlen(buf), ",\"lit\":true");
    /* rust, corrosion, burns and rot, poison and grease are in the name too, but so may be the
       same words the hero called it by */
    if (is_damageable(o) && greatest_erosion(o)
        && (o->oclass == WEAPON_CLASS || is_weptool(o) || o->oclass == ARMOR_CLASS
            || o->oclass == BALL_CLASS || o->oclass == CHAIN_CLASS))
        snprintf(eos(buf), size - strlen(buf), ",\"ero\":%d", greatest_erosion(o));
    if (o->opoisoned && is_poisonable(o))
        snprintf(eos(buf), size - strlen(buf), ",\"poison\":true");
    if (o->greased)
        snprintf(eos(buf), size - strlen(buf), ",\"grease\":true");
    if (o->oartifact && o->dknown) { /* then its name says so */
        char art[BUFSZ];

        wh_artifact_facts(o, art);
        if (*art)
            snprintf(eos(buf), size - strlen(buf), ",\"art\":%s", art);
    }
}

static void
emit_menu_item(int idx)
{
    MenuItem *item = &g_menu.items[idx];

    char escaped[1024];
    json_escape(item->text, escaped, sizeof(escaped));
    
    /* Escape special characters in accelerators for JSON */
    char accel_str[16];
    char group_accel_str[16];
    char accel_char = item->accel ? item->accel : ' ';
    char group_char = item->group_accel ? item->group_accel : ' ';
    
    if (accel_char == '"' || accel_char == '\\') {
        snprintf(accel_str, sizeof(accel_str), "\\%c", accel_char);
    } else {
        snprintf(accel_str, sizeof(accel_str), "%c", accel_char);
    }
    
    if (group_char == '"' || group_char == '\\') {
        snprintf(group_accel_str, sizeof(group_accel_str), "\\%c", group_char);
    } else {
        snprintf(group_accel_str, sizeof(group_accel_str), "%c", group_char);
    }
    
    /* "wt": the object's actual weight (owt) for object entries: the whole
       stack, a container with its contents (bag of holding rules applied).
       Omitted when the entry is not an object. */
    char wt_str[400] = "";
    if (item->glyph != NO_GLYPH) {
        struct obj *mobj = menu_obj(&item->identifier);
        if (mobj) {
            snprintf(wt_str, sizeof(wt_str), ",\"wt\":%d", (int) mobj->owt);
            /* WebHack-Steam#47: a shop's goods the hero carries without
               having paid: "unpaid" for the object itself, "price" what
               it (and any unpaid contents) costs. */
            if (mobj->where == OBJ_INVENT
                && (mobj->unpaid
                    || (Has_contents(mobj) && count_unpaid(mobj->cobj))))
                snprintf(eos(wt_str), sizeof(wt_str) - strlen(wt_str),
                         ",\"unpaid\":%s,\"price\":%ld",
                         mobj->unpaid ? "true" : "false",
                         unpaid_cost(mobj, TRUE));
            item_facts(mobj, eos(wt_str),
                       (int) (sizeof(wt_str) - strlen(wt_str)));
        }
    }

    char buf[2048];
    snprintf(buf, sizeof(buf),
             "{\"id\":%d,\"item_id\":%d,\"text\":\"%s\",\"accel\":\"%s\","
             "\"group_accel\":\"%s\",\"glyph\":%d,\"attr\":%d,"
             "\"selectable\":%s,\"selected\":%s%s}",
             g_menu.menu_id,
             (int)(item - g_menu.items),  /* Use array index as item_id */
             escaped,
             accel_str,
             group_accel_str,
             item->glyph,
             item->attr,
             item->selectable ? "true" : "false",
             item->selected ? "true" : "false",
             wt_str);
    emit_event("MENU_ITEM", buf);
}

/* a question put together from translated pieces, as pline() tidies a line */
static const char *
tidy_question(const char *q)
{
    static char line[BUFSZ * 2];

    strncpy(line, q ? q : "", sizeof line - 16);
    line[sizeof line - 16] = '\0';
    nhi18n_tidy(line);
    return line;
}

static void
emit_menu_end(void)
{
    char escaped[1024];
    char buf[2048];

    json_escape(tidy_question(g_menu.prompt), escaped, sizeof(escaped));
    snprintf(buf, sizeof(buf),
             "{\"id\":%d,\"prompt\":\"%s\",\"count\":%d}",
             g_menu.menu_id, escaped, g_menu.item_count);
    emit_event("MENU_END", buf);
}

static void
headless_add_menu(winid window, int glyph, const ANY_P *identifier,
                  CHAR_P accelerator, CHAR_P group_accel, int attr,
                  const char *str, BOOLEAN_P presel)
{
    if (!g_menu.active || g_menu.item_count >= MAX_MENU_ITEMS) {
        return;
    }
    
    if (!str) str = "";
    
    MenuItem *item = &g_menu.items[g_menu.item_count++];
    
    /* Store item data */
    item->identifier = identifier ? *identifier : zeroany;
    strncpy(item->text, str, sizeof(item->text) - 1);
    item->text[sizeof(item->text) - 1] = '\0';
    item->accel = accelerator;
    item->group_accel = group_accel;
    item->glyph = glyph;
    item->attr = attr;
    item->selectable = (identifier && identifier->a_obj != NULL);
    item->selected = presel;
    item->count = 0;
    
    if (!g_menu.deferred)
        emit_menu_item((int) (item - g_menu.items));
}

static void
headless_end_menu(winid window, const char *prompt)
{
    if (!g_menu.active) {
        return;
    }
    
    /* Store prompt */
    if (prompt) {
        strncpy(g_menu.prompt, prompt, sizeof(g_menu.prompt) - 1);
        g_menu.prompt[sizeof(g_menu.prompt) - 1] = '\0';
    } else {
        g_menu.prompt[0] = '\0';
    }
    
    if (!g_menu.deferred)
        emit_menu_end();
}

static int
headless_select_menu(winid window, int how, MENU_ITEM_P **selected)
{
    if (!g_menu.active) {
        *selected = NULL;
        return 0;
    }
    
    g_menu.how = how;

    /* WebHack-Steam#35: an object menu answered by the objects the player
       already chose (pickup, loot, tip); anything else is shown after all */
    if (g_menu.deferred) {
        int i, n = 0;
        MENU_ITEM_P *pick;
        long part = wh_presel_count();

        g_menu.deferred = FALSE;
        if (how != PICK_NONE)
            for (i = 0; i < g_menu.item_count; i++)
                if (g_menu.items[i].selectable
                    && wh_presel_is(menu_obj(&g_menu.items[i].identifier)))
                    n++;
        if (n > 0) {
            if (how == PICK_ONE)
                n = 1;
            pick = (MENU_ITEM_P *) alloc(n * sizeof(menu_item));
            n = 0;
            for (i = 0; i < g_menu.item_count; i++)
                if (g_menu.items[i].selectable
                    && wh_presel_is(menu_obj(&g_menu.items[i].identifier))) {
                    pick[n].item = g_menu.items[i].identifier;
                    pick[n].count = -1L;
                    if (++n == 1 && how == PICK_ONE)
                        break;
                }
            /* part of the one stack chosen (pick up 5 of 30 rocks) */
            if (n == 1 && part > 0L)
                pick[0].count = part;
            *selected = pick;
            g_menu.active = FALSE;
            return n;
        }
        emit_menu_begin();
        for (i = 0; i < g_menu.item_count; i++)
            emit_menu_item(i);
        emit_menu_end();
    }

    /* Send REQ:MENU_SELECT and block for response */
    char req_buf[512];
    snprintf(req_buf, sizeof(req_buf), "{\"id\":%d,\"how\":%d}", 
             g_menu.menu_id, how);
    
    char response[16384];
    int req_id = g_next_req_id++;
    send_request("MENU_SELECT", req_id, req_buf, response, sizeof(response));
    
    /* Parse response to extract selected items */
    /* Response format: {"items":[{"item_id":N,"count":C},...]} */
    
    int selected_count = 0;
    MENU_ITEM_P *items = NULL;
    
    /* Simple parser: count items array entries */
    const char *p = strstr(response, "\"items\"");
    if (p) {
        p = strchr(p, '[');
        if (p) {
            p++;
            /* Count comma-separated objects */
            int depth = 0;
            const char *scan = p;
            while (*scan && *scan != ']') {
                if (*scan == '{') {
                    if (depth == 0) selected_count++;
                    depth++;
                } else if (*scan == '}') {
                    depth--;
                }
                scan++;
            }
        }
    }
    
    if (selected_count > 0) {
        items = (MENU_ITEM_P *) alloc(selected_count * sizeof(menu_item));
        
        /* Parse each selected item */
        p = strstr(response, "\"items\"");
        if (p) {
            p = strchr(p, '[');
            if (p) {
                p++;
                int idx = 0;
                while (*p && *p != ']' && idx < selected_count) {
                    /* Find item_id */
                    const char *id_pos = strstr(p, "\"item_id\"");
                    if (!id_pos || id_pos > strchr(p, ']')) break;
                    
                    int item_id = parse_json_field_int(id_pos, "item_id");
                    long count = -1;  /* Default to -1 (all) like NetHack expects */
                    
                    /* Find count if present */
                    const char *count_pos = strstr(id_pos, "\"count\"");
                    if (count_pos && count_pos < strchr(id_pos, '}')) {
                        count = parse_json_field_int(count_pos, "count");
                        /* NetHack uses -1 to mean "all", so preserve it */
                    }
                    
                    /* Store in result */
                    if (item_id >= 0 && item_id < g_menu.item_count) {
                        items[idx].item = g_menu.items[item_id].identifier;
                        items[idx].count = count;
                        idx++;
                    }
                    
                    /* Move to next item */
                    p = strchr(id_pos, '}');
                    if (p) p++;
                }
                selected_count = idx;  /* Actual count of parsed items */
            }
        }
    }
    
    *selected = items;
    g_menu.active = FALSE;
    return selected_count;
}

/* ========================================================================
 * WINDOW PORT API: STATUS (stubs for M1, implemented in M4)
 * ======================================================================== */

static void
headless_status_init(void)
{
    /* M4: Initialize status cache */
    memset(&g_status, 0, sizeof(g_status));
    
    /* Call generic status initialization to set up status_vals arrays */
    genl_status_init();
}

static void
headless_status_finish(void)
{
    /* M4: status cleanup - call generic cleanup */
    genl_status_finish();
}

static void
headless_status_enablefield(int fieldidx, const char *nm, const char *fmt, BOOLEAN_P enable)
{
    /* M4: configure status fields - delegate to generic handler */
    genl_status_enablefield(fieldidx, nm, fmt, enable);
}

static void
headless_status_update(int idx, genericptr_t ptr, int chg, int percent, int color, unsigned long *colormasks)
{
    /* M4: Update status fields and emit STATUS event on BL_FLUSH/BL_RESET */
    (void)chg;
    (void)percent;
    (void)color;
    (void)colormasks;
    
    char *text = (char *)ptr;
    long *condptr = (long *)ptr;
    
    /* Handle special indices */
    if (idx == BL_FLUSH || idx == BL_RESET) {
        /* Emit STATUS event with all cached values 
         * BL_RESET means "force redisplay" not "clear cache"
         * Both BL_FLUSH and BL_RESET should emit current status without clearing
         */
        char buf[1024];
        char escaped_title[512];
        char escaped_str[64];
        char escaped_dex[64];
        char escaped_con[64];
        char escaped_int[64];
        char escaped_wis[64];
        char escaped_cha[64];
        char escaped_align[64];
        
        /* Escape strings for JSON */
        json_escape(g_status.title, escaped_title, sizeof(escaped_title));
        json_escape(g_status.str, escaped_str, sizeof(escaped_str));
        json_escape(g_status.dex, escaped_dex, sizeof(escaped_dex));
        json_escape(g_status.con, escaped_con, sizeof(escaped_con));
        json_escape(g_status.intel, escaped_int, sizeof(escaped_int));
        json_escape(g_status.wis, escaped_wis, sizeof(escaped_wis));
        json_escape(g_status.cha, escaped_cha, sizeof(escaped_cha));
        json_escape(g_status.align, escaped_align, sizeof(escaped_align));
        
        snprintf(buf, sizeof(buf),
                 "{\"title\":\"%s\",\"str\":\"%s\",\"dex\":\"%s\",\"con\":\"%s\","
                 "\"int\":\"%s\",\"wis\":\"%s\",\"cha\":\"%s\",\"align\":\"%s\","
                 "\"gold\":%ld,\"hp\":%d,\"hpmax\":%d,\"pw\":%d,\"pwmax\":%d,"
                 "\"ac\":%d,\"xlvl\":%d,\"dlvl\":%d,\"exp\":%ld,"
                 "\"enc\":%d,\"hunger\":%d,\"cond\":%lu,\"turn\":%ld,\"score\":%ld,"
                 "\"mode\":\"%s\",\"wt\":%d,\"wtcap\":%d}",
                 escaped_title, escaped_str, escaped_dex, escaped_con,
                 escaped_int, escaped_wis, escaped_cha, escaped_align,
                 g_status.gold, g_status.hp, g_status.hpmax,
                 g_status.pw, g_status.pwmax,
                 g_status.ac, g_status.xlvl, g_status.dlvl,
                 g_status.exp, g_status.enc, g_status.hunger,
                 g_status.cond, g_status.turn, g_status.score,
                 /* play mode: clients use it to label non-scoring games
                    and to withhold achievements outside normal play */
                 wizard ? "debug" : discover ? "explore" : "normal",
                 /* carried weight and carrying capacity, for the
                    inventory panel's weight bar (inv_weight() is the
                    excess over the capacity, so add it back) */
                 inv_weight() + weight_cap(), weight_cap());
        // fprintf(stdout, "[STATUS] BL_FLUSH: turn=%ld\n", g_status.turn);
        emit_event("STATUS", buf);
        return;
    }
    
    if (idx < 0 || idx >= MAXBLSTATS) {
        return;  /* Invalid index */
    }
    
    /* Update cached fields based on index */
    switch (idx) {
    case BL_TITLE:
        if (text) {
            strncpy(g_status.title, text, sizeof(g_status.title) - 1);
            g_status.title[sizeof(g_status.title) - 1] = '\0';
        }
        break;
    case BL_STR:
        /* Format: " St:13" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.str, val, sizeof(g_status.str) - 1);
            g_status.str[sizeof(g_status.str) - 1] = '\0';
        }
        break;
    case BL_DX:
        /* Format: " Dx:18" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.dex, val, sizeof(g_status.dex) - 1);
            g_status.dex[sizeof(g_status.dex) - 1] = '\0';
        }
        break;
    case BL_CO:
        /* Format: " Co:13" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.con, val, sizeof(g_status.con) - 1);
            g_status.con[sizeof(g_status.con) - 1] = '\0';
        }
        break;
    case BL_IN:
        /* Format: " In:10" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.intel, val, sizeof(g_status.intel) - 1);
            g_status.intel[sizeof(g_status.intel) - 1] = '\0';
        }
        break;
    case BL_WI:
        /* Format: " Wi:10" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.wis, val, sizeof(g_status.wis) - 1);
            g_status.wis[sizeof(g_status.wis) - 1] = '\0';
        }
        break;
    case BL_CH:
        /* Format: " Ch:11" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            const char *val = colon ? colon + 1 : text;
            strncpy(g_status.cha, val, sizeof(g_status.cha) - 1);
            g_status.cha[sizeof(g_status.cha) - 1] = '\0';
        }
        break;
    case BL_ALIGN:
        if (text) {
            strncpy(g_status.align, text, sizeof(g_status.align) - 1);
            g_status.align[sizeof(g_status.align) - 1] = '\0';
        }
        break;
    case BL_GOLD:
        /* Gold comes formatted as "$:5000" or "\GXXXXNNNN:5000" */
        /* Skip to the colon and parse the number after it */
        if (text) {
            const char *colon = strchr(text, ':');
            if (colon) {
                g_status.gold = atol(colon + 1);
            } else {
                /* Fallback: try to parse as-is */
                g_status.gold = atol(text);
            }
        }
        break;
    case BL_HP:
        /* Format: " HP:14" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            g_status.hp = atoi(colon ? colon + 1 : text);
        }
        break;
    case BL_HPMAX:
        /* Format: "(14)" - just parse the number */
        if (text) g_status.hpmax = atoi(text);
        break;
    case BL_ENE:  /* Energy/Power/Mana */
        /* Format: " Pw:5" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            g_status.pw = atoi(colon ? colon + 1 : text);
        }
        break;
    case BL_ENEMAX:
        /* Format: "(5)" - just parse the number */
        if (text) g_status.pwmax = atoi(text);
        break;
    case BL_AC:
        /* Format: " AC:6" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            g_status.ac = atoi(colon ? colon + 1 : text);
        }
        break;
    case BL_XP:  /* Experience level */
        /* Format: " Xp:1" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            g_status.xlvl = atoi(colon ? colon + 1 : text);
        }
        break;
    case BL_EXP:  /* Experience points */
        if (text) {
            g_status.exp = atol(text);
        }
        break;
    case BL_LEVELDESC:
        /* Parse "Dlvl:5" or "Home 1" format */
        if (text) {
            const char *colon = strchr(text, ':');
            if (colon) {
                g_status.dlvl = atoi(colon + 1);
            } else {
                /* Try to find a number at end */
                const char *p = text + strlen(text) - 1;
                while (p > text && isdigit((unsigned char)*p)) p--;
                if (p < text + strlen(text) - 1) {
                    g_status.dlvl = atoi(p + 1);
                } else {
                    g_status.dlvl = 1;  /* Default */
                }
            }
        }
        break;
    case BL_CAP:  /* Encumbrance */
        /* Text is like "Burdened", "Stressed", etc. */
        if (text) {
            if (strstr(text, "Overloaded")) g_status.enc = 5;
            else if (strstr(text, "Overtaxed")) g_status.enc = 4;
            else if (strstr(text, "Strained")) g_status.enc = 3;
            else if (strstr(text, "Stressed")) g_status.enc = 2;
            else if (strstr(text, "Burdened")) g_status.enc = 1;
            else g_status.enc = 0;
        }
        break;
    case BL_HUNGER:
        /* Text is like "Hungry", "Weak", "Fainting", "Satiated", etc. */
        if (text) {
            if (strstr(text, "Satiated")) g_status.hunger = 1;
            else if (strstr(text, "Hungry")) g_status.hunger = -1;
            else if (strstr(text, "Weak")) g_status.hunger = -2;
            else if (strstr(text, "Fainting")) g_status.hunger = -3;
            else g_status.hunger = 0;  /* Normal */
        }
        break;
    case BL_CONDITION:
        /* Condition is a bitmask passed as long* */
        if (condptr) {
            g_status.cond = (unsigned long)*condptr;
        }
        break;
    case BL_TIME:
        /* Format: " T:123" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            long new_turn = atol(colon ? colon + 1 : text);
            // if (new_turn != g_status.turn) {
            //     fprintf(stdout, "[STATUS] Turn update: %ld -> %ld (text='%s')\n", 
            //             g_status.turn, new_turn, text);
            // }
            g_status.turn = new_turn;
        }
        break;
    case BL_SCORE:
        /* Format: " S:0" - skip past the colon */
        if (text) {
            const char *colon = strchr(text, ':');
            g_status.score = atol(colon ? colon + 1 : text);
        }
        break;
    default:
        /* Other fields not tracked */
        break;
    }
}

/* ========================================================================
 * WINDOW PORT API: MISCELLANEOUS
 * ======================================================================== */

static void
headless_mark_synch(void)
{
    /* Flush any batched map output.
     * Note: Primary emission now happens in nhgetch() before input.
     * mark_synch() is still called by NetHack in some cases. */
    note_mons_hp();
    note_under();
    if (g_map_dirty) {
        emit_map_frame();
        g_cursor_dirty = 0;
    } else if (g_cursor_dirty) {
        emit_map_frame_ex(1);
        g_cursor_dirty = 0;
    }
    if (g_out) fflush(g_out);
}

static void
headless_wait_synch(void)
{
    /* Block until client acknowledges - for M2, flush and mark_synch */
    headless_mark_synch();
}

static void
headless_cliparound(int x, int y)
{
    /* cliparound is for VIEWPORT scrolling, not cursor positioning.
     * It tells the display which portion of the map to show.
     * For our full-map emit model, we don't need viewport logic.
     * Do NOT set g_cursor here - that's curs()'s job. */
    (void)x;
    (void)y;
    /* No action needed - we emit the full map in nhgetch() */
}

static void
headless_update_inventory(void)
{
    /* M3: inventory updates */
    /* When perm_invent is enabled, the game calls this to notify the frontend
     * that inventory has changed (item picked up, dropped, used, etc.)
     * Frontend should refresh its permanent inventory display */
    // fprintf(stderr, "[headless] update_inventory: perm_invent=%d worth_saving=%d\n", 
    //         iflags.perm_invent, program_state.something_worth_saving);
    if (iflags.perm_invent && program_state.something_worth_saving) {
        emit_event("UPDATE_INVENTORY", NULL);
    }
}

static void
headless_print_glyph(winid window, XCHAR_P x, XCHAR_P y, int glyph, int bkglyph);

static void
headless_issue_mark_synch(winid window)
{
    headless_mark_synch();
}

static void
headless_delay_output(void)
{
    /* Visual delay - no-op for headless */
}

static void
headless_change_color(int color, long rgb, int reverse)
{
    /* M4: color customization */
}

static char *
headless_get_color_string(void)
{
    return (char *) 0;
}

static void
headless_start_screen(void)
{
    /* no-op */
}

static void
headless_end_screen(void)
{
    /* no-op */
}

static void
headless_outrip(winid window, int how, time_t when)
{
    /* M5: death screen */
    emit_message(_("Game Over"), "bold");
}

static void
headless_preference_update(const char *pref)
{
    /* M5: handle preference changes */
}

static char *
headless_getmsghistory(BOOLEAN_P init)
{
    /* M5: message history */
    return (char *) 0;
}

static void
headless_putmsghistory(const char *msg, BOOLEAN_P is_restoring)
{
    /* M5: message history */
}

static void
headless_status_threshold(int idx, genericptr_t threshold, int behavior, int under, int over)
{
    /* M4: status thresholds */
}

static boolean
headless_can_suspend_yes(void)
{
    return TRUE;
}

/* Stub functions (to be implemented in later milestones) */
void
headless_nhbell(void)
{
    emit_event("BELL", NULL);
}

int
headless_doprev_message(void)
{
    /* M5: previous message navigation */
    return 0;
}

void
headless_number_pad(int state)
{
    /* M2: numpad configuration */
    (void)state;
}

/* ========================================================================
 * WINDOW PORT STRUCTURE
 * ======================================================================== */

struct window_procs headless_procs = {
    "headless",                     /* name */
    WC_COLOR | WC_HILITE_PET        /* wincap */
        | WC_ALIGN_MESSAGE | WC_ALIGN_STATUS
        | WC_INVERSE | WC_SCROLL_AMOUNT
        | WC_SCROLL_MARGIN | WC_MAP_MODE
        | WC_FONT_MESSAGE | WC_FONT_STATUS
        | WC_FONT_MENU | WC_FONT_TEXT
        | WC_FONT_MAP | WC_TILE_WIDTH
        | WC_TILE_HEIGHT | WC_TILE_FILE
        | WC_VARY_MSGCOUNT | WC_WINDOWCOLORS
        | WC_PLAYER_SELECTION,
    WC2_FULLSCREEN | WC2_SOFTKEYBOARD  /* wincap2 */
        | WC2_WRAPTEXT | WC2_HILITE_STATUS
        | WC2_FLUSH_STATUS | WC2_RESET_STATUS
        | WC2_HITPOINTBAR
        | WC2_URGENT_MESG | WC2_SUPPRESS_HIST,
#ifdef TEXTCOLOR
    {1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1},   /* has_color */
#else
    {1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1},
#endif
    headless_init_nhwindows,
    headless_player_selection,
    headless_askname,
    headless_get_nh_event,
    headless_exit_nhwindows,
    headless_suspend_nhwindows,
    headless_resume_nhwindows,
    headless_create_nhwindow,
    headless_clear_nhwindow,
    headless_display_nhwindow,
    headless_destroy_nhwindow,
    headless_curs,
    headless_putstr,
    genl_putmixed,                  /* Use generic */
    headless_display_file,
    headless_start_menu,
    headless_add_menu,
    headless_end_menu,
    headless_select_menu,
    genl_message_menu,              /* Use generic */
    headless_update_inventory,
    headless_mark_synch,
    headless_wait_synch,
#ifdef CLIPPING
    headless_cliparound,
#endif
#ifdef POSITIONBAR
    (void (*)(char *)) 0,
#endif
    headless_print_glyph,
    headless_raw_print,
    headless_raw_print_bold,
    headless_nhgetch,
    headless_nh_poskey,
    headless_nhbell,
    headless_doprev_message,
    headless_yn_function,
    headless_getlin,
    headless_get_ext_cmd,
    headless_number_pad,
    headless_delay_output,
#ifdef CHANGE_COLOR
    headless_change_color,
#ifdef MAC
    0,                              /* change_background (not implemented) */
    0,                              /* set_font_name (not implemented) */
#endif
    headless_get_color_string,
#endif
    headless_start_screen,
    headless_end_screen,
    headless_outrip,
    headless_preference_update,
    headless_getmsghistory,
    headless_putmsghistory,
    headless_status_init,
    headless_status_finish,
    headless_status_enablefield,
    headless_status_update,
    headless_can_suspend_yes,
};

#endif /* HEADLESS */
/*winheadless.c*/

