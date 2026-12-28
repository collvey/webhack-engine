/* The free demo of a product that sells the whole game: the main dungeon ends
 * at a level the client chooses (Module.demoLevels), its side branches the
 * Gnomish Mines and Sokoban are whole. See protocol/demo.md. */
#ifndef WHDEMO_H
#define WHDEMO_H

/* the last level of the main dungeon in this build, 0: the whole game */
extern int NDECL(wh_demo_levels);
/* do.c dodown(): the way down here leaves the demo. The hero stays, and the
   DEMO event goes out at the next wait for a command */
extern boolean NDECL(wh_demo_stops_descent);
/* each time the engine waits for a command: the DEMO event (caller frees),
   or NULL */
extern char *NDECL(wh_demo_json);

#endif /* WHDEMO_H */
