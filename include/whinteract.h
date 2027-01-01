/* WebHack player interaction: engine-side resolution and execution
 * (collvey/WebHack-Steam#35).
 *
 * The client never guesses game state. Each time the engine waits for a
 * command it sends an INTERACT event built by wh_interact_json(): what is
 * underfoot, what every target around the hero allows, and the default
 * target/action. When the player picks a target and an action, the client
 * sends an ACTION; the port hands it to wh_action_set_json() and returns a
 * click with mod WH_CLICK_ACTION, which click_to_cmd() turns into the hidden
 * command dowhaction(). That command pre-selects the chosen objects and
 * directions and calls the ordinary command function, whose prompts consult
 * the pre-selection instead of asking. With nothing pre-selected every
 * helper below behaves exactly like the prompt it replaces.
 */
#ifndef WHINTERACT_H
#define WHINTERACT_H

#define WH_CLICK_ACTION 77      /* nh_poskey() mod value for an ACTION */
#define WH_ACTION_KEY (0x80 | '_') /* M('_'): key of the hidden #whaction command */
#define WH_FINGERS_ID 0xFFFFFFFFU /* "your fingers" for engraving */

/* INTERACT payload; caller frees the returned buffer. */
extern char *NDECL(wh_interact_json);

/* Store a pending ACTION (raw JSON from the client). */
extern void FDECL(wh_action_set_json, (const char *));
/* click_to_cmd() hook: command string for the pending action. */
extern const char *NDECL(wh_action_cmd);
/* the TRAVEL event that answers a step of "travel" (caller frees), or NULL */
extern char *NDECL(wh_travel_json);
/* The hidden command that executes the pending action. */
extern int NDECL(dowhaction);
/* LOOKAT: the far-look text of a map square, as JSON (caller frees). */
extern char *FDECL(wh_lookat_json, (const char *));
/* LEVELS and LEVEL_MAP (protocol/level-maps.md): the levels whose maps the
   hero remembers, and one of those maps; caller frees */
extern char *NDECL(wh_levels_json);
extern char *FDECL(wh_level_map_json, (const char *));
/* OBJECTS (WebHack-Steam#189): the hero's knowledge of every object type
   with looks of its own, when it changed since the last call (else NULL;
   caller frees). */
extern char *NDECL(wh_objects_json_if_changed);
/* NAMES (WebHack-Steam#196): the names the game shows for every object type,
   monster, terrain and symbol class, once per language (else NULL; caller
   frees). */
extern char *NDECL(wh_names_json_if_changed);
/* pager.c: the name of what is shown at <x,y> */
extern struct permonst *FDECL(lookat, (int, int, char *, char *));

/* pray.c, weapon.c: what the hero's own menu points out (protocol/self.md) */
extern const char *NDECL(wh_major_trouble);
/* sacrifices and prayers (protocol/altar.md) */
extern const char *FDECL(wh_offering, (int, struct obj *, const char **));
extern int NDECL(wh_claim_odds);
extern boolean NDECL(wh_claim_angers_priest);
extern const char *FDECL(wh_pray_to, (const char **));
extern int NDECL(wh_skills_ready);
/* pray.c: turns since the last prayer (-1 none yet, -2 not known: an old
   save), and the chance in percent that one now would be heard, -1 if that
   cannot be said (protocol/self.md) */
extern void NDECL(wh_prayed_init);
extern long NDECL(wh_prayed_ago);
extern int NDECL(wh_prayer_odds);
/* SKILLS (protocol/skills.md): every skill of the hero, as JSON (caller
   frees). wh_skills_open(): #enhance was given; TRUE when the interface has
   a panel for it, which then opens. */
extern char *FDECL(wh_skills_json, (BOOLEAN_P));
extern boolean NDECL(wh_skills_open);
/* HERO: everything about the hero (protocol/hero.md; caller frees) */
extern char *FDECL(wh_hero_json, (BOOLEAN_P));
/* ^X was given; TRUE when the interface has the page, which then opens */
extern boolean NDECL(wh_hero_open);
/* cmd.c: sentences of ^X for it, each handed to the function */
#define WH_ENL_NOW 0
#define WH_ENL_PICKUP 1
#define WH_ENL_MORE 2
extern void FDECL(wh_enlighten, (int, void (*)(const char *)));
extern int FDECL(wh_skill_object, (int));
extern const char *FDECL(wh_skill_name, (int));
extern int FDECL(wh_skill_cost, (int, int));
extern boolean FDECL(wh_skill_bonus, (int, int, int *, int *));
extern void FDECL(wh_skill_advance, (int));
/* spell.c: the hero's hardest known spell of a school, or -1; its failure
   rate were the school's skill at `level' */
extern int FDECL(wh_school_spell, (int));
extern int FDECL(wh_spell_fail_at, (int, int, int));

/* cmd.c: replace the pending key queue (directions for prompts). */
extern void FDECL(wh_queue_keys, (const char *));

/* Pre-selection consulted by the prompts. */
extern boolean NDECL(wh_presel_active);
extern boolean FDECL(wh_presel_is, (struct obj *));
extern struct obj *FDECL(wh_presel_invent, (const char *));
extern long NDECL(wh_presel_count);
extern char FDECL(wh_presel_ynq, (struct obj *, const char *, int));
extern char FDECL(wh_presel_yn_terrain, (const char *));
extern boolean NDECL(wh_presel_trap_only);
extern boolean FDECL(wh_presel_spell, (int *));
extern int FDECL(wh_presel_menu, (struct obj **, int));
extern char NDECL(wh_presel_hand);
extern boolean FDECL(wh_presel_act, (const char *));
extern boolean FDECL(wh_presel_pos, (coord *));
/* shk.c dopay(): -1 whole bill; 1 o is (inside) the chosen item; 0 not */
extern int FDECL(wh_presel_pay, (struct obj *));
/* do_name.c: name the monster at the chosen square */
extern void NDECL(do_mname);

/* What eating something would do to the hero now (src/eat.c, protocol/food.md).
   A key that starts with '+' is good news, the others are warnings. */
#define WH_FOOD_MAX 16
struct wh_food {
    int mon;   /* the monster whose flesh it is, or NON_PM */
    int nut;   /* nutrition left in it; -1 not known */
    int time;  /* turns to eat it; -1 not known (a tin) */
    int after; /* the hero's hunger state after it (u.uhs); -1 not known */
    int rot;   /* chance in percent of a rotten bite */
    int n;
    const char *k[WH_FOOD_MAX];
    int pct[WH_FOOD_MAX];
    int ngain;
    const char *gain[12]; /* intrinsics it can give that the hero lacks */
};
extern void FDECL(wh_food_facts, (struct obj *, struct wh_food *));

#endif /* WHINTERACT_H */
