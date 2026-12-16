/* WebHack tutorial game (collvey/webhack-engine#45, tracker
 * collvey/WebHack-Steam#84; design: "NetHack 5.0 教程设计记录与 WebHack Steam
 * 迁移计划").
 *
 * A tutorial game is a game of its own, started with the character option
 * `tutorial`: the hero the player just created, with an empty pack and no
 * pet, on the fixed levels dat/tut-1.des and dat/tut-2.des in place of
 * dungeon levels 1 and 2. It is never scored; it can be saved and read back
 * (collvey/webhack-engine#61) and is a tutorial game again then; stepping into
 * any magic portal (or #quit) ends it with a NOTE "tutorial-exit", and the
 * client then starts the real game with the same character options.
 *
 * NetHack 5.0 does this inside the real game by stashing and restoring the
 * hero (nhl_gamestate) and with three level flags 3.6.7 lacks (nomongen,
 * nodeathdrops, noautosearch). Here the flag below stands for all of it.
 * It is a plain global on purpose: `struct flag` is part of the save and
 * level-file version check. For a save it is copied into spare bits of
 * u.uevent (wh_tutorial_to_save, wh_tutorial_from_save).
 */
#ifndef WHTUTORIAL_H
#define WHTUTORIAL_H

extern boolean wh_tutorial;

/* mklev.c: the level file to load for the current level, or null */
extern const char *NDECL(wh_tutorial_level);
/* mklev.c: after that level has been made */
extern void NDECL(wh_tutorial_level_made);
/* allmain.c newgame(): empty the pack, forget the starting spells */
extern void NDECL(wh_tutorial_strip_hero);
/* allmain.c: once per turn */
extern void NDECL(wh_tutorial_turn);
/* trap.c lava_effects(): put the hero back at the lesson's way in; TRUE if done */
extern boolean NDECL(wh_tutorial_lava);
/* The foe of the first fight (whtutorial.c): is this it; does this blow in
   melee land; what does a blow that landed take off */
extern boolean FDECL(wh_tutorial_foe, (struct monst *));
extern boolean FDECL(wh_tutorial_foe_hit, (struct monst *));
extern int FDECL(wh_tutorial_foe_damage, (struct monst *));
/* save.c, restore.c: the tutorial's own state goes into and comes out of
   the saved hero (collvey/webhack-engine#61) */
extern void NDECL(wh_tutorial_to_save);
extern void NDECL(wh_tutorial_from_save);
/* trap.c (a magic portal), end.c (#quit): end the tutorial game; no return */
extern void NDECL(wh_tutorial_exit);

#endif /* WHTUTORIAL_H */
