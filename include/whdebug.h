/* WebHack debug command line (src/whdebug.c). */
#ifndef WHDEBUG_H
#define WHDEBUG_H

/* full map vision: every square, monster and object of the level is shown */
extern boolean wh_fullmap;
/* set by "#debug level" for the level change it schedules: do.c goto_level()
   then skips the two rules that would refuse it (no Amulet for the planes,
   no leave from the quest leader past the quest's first level) */
extern boolean wh_debug_goto;

/* run one debug command line; takes no game time */
extern int FDECL(wh_debug_run, (const char *));
/* the extended command "#debug" */
extern int NDECL(dowhdebug);
/* cmd.c parse(): redraw the level in full before waiting for a command */
extern void NDECL(wh_fullmap_apply);

#endif /* WHDEBUG_H */
