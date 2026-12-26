/* Auto-explore (design: "自动探索方案"): the engine picks and takes one step
 * per ACTION {"a":"explore"}; the client asks for the next one while the
 * EXPLORE event says "on". Reads only what the hero knows. See
 * protocol/explore.md. */
#ifndef WHEXPLORE_H
#define WHEXPLORE_H

#define WHX_WALK 0   /* explore the level */
#define WHX_FIND 1   /* no way on: boulders, locked doors, searching */
#define WHX_REST 2   /* search in place until healed */

/* "original level generation" chosen for this game (saved with the hero) */
extern boolean wh_vanilla_maps;
extern void NDECL(wh_explore_to_save);
extern void NDECL(wh_explore_from_save);

/* one step; fresh: the player asked just now; items: stop for new objects.
   Returns 1 when it took time. */
extern int FDECL(wh_explore_step, (int, int, int));
/* each time the engine waits for a command: the EXPLORE event that answers
   the last step (caller frees), or NULL */
extern char *NDECL(wh_explore_json);

/* mklev.c: an ordinary level was just made; open what hides or bars the way
   between its stairs */
extern void NDECL(wh_open_way_to_stairs);

#endif /* WHEXPLORE_H */
