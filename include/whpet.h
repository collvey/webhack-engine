/* The interface's one pet avatar ("宠物走丢" in the design document): which
 * pet it shows, and what it shows of it. See src/whpet.c. */
#ifndef WHPET_H
#define WHPET_H

struct wh_petinfo {
    unsigned id;          /* m_id; 0 = no pet to show */
    int glyph;            /* its pet glyph, never a hallucinated one */
    char name[BUFSZ / 2]; /* given name, or what it is */
    int hp, hpmax;        /* as the hero last saw them */
    boolean seen;         /* the hero sees or senses it now */
    int dir;              /* not seen, on this level: 0..7 = N NE E SE S SW W NW */
    boolean away;         /* on another level */
    d_level lev;          /* the level it is on */
};

/* bring the record up to date and return it */
extern struct wh_petinfo *NDECL(wh_pet_update);
/* ACTION {"a":"pet","line":...}: "forget", or "restore ..." after a load */
extern void FDECL(wh_pet_action, (const char *));

#endif /* WHPET_H */
