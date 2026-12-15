/* WebHack damage estimate (collvey/webhack-engine#62): what an attack would
 * do, asked before it is made. See src/whestimate.c.
 */
#ifndef WHESTIMATE_H
#define WHESTIMATE_H

/* An estimate is being worked out: functions shared with the real attack
   (find_roll_to_hit() and the like) change nothing and wake nobody. */
extern int wh_estimating;

/* rnd.c RND(): 0 = the game's dice; otherwise the dice are not rolled and
   each roll is its lowest value (1), its highest (2), or a value from the
   estimate's own generator (3). */
extern int wh_rng_probe;
extern int FDECL(wh_probe_roll, (int));

/* ESTIMATE: the answer to a query, as JSON (caller frees). */
extern char *FDECL(wh_estimate_json, (const char *));

/* uhitm.c */
extern boolean FDECL(shade_aware, (struct obj *));

/* dothrow.c, shared with the real throw */
extern int FDECL(wh_volley_limit, (struct obj *, boolean *, boolean *));
extern int FDECL(wh_throw_range, (struct obj *, BOOLEAN_P, int *));
extern int FDECL(wh_thit_number, (struct monst *, struct obj *, int *));

#endif /* WHESTIMATE_H */
