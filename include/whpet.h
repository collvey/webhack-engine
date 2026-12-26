/* The interface's pet avatars ("宠物走丢" in the design document): what it
 * shows of each pet. See src/whpet.c. */
#ifndef WHPET_H
#define WHPET_H

#define WH_MAXPETS 24

struct wh_petinfo {
    unsigned id;          /* m_id */
    int glyph;            /* its pet glyph, never a hallucinated one */
    char name[BUFSZ / 2]; /* given name, or what it is */
    int hp, hpmax;        /* as the hero last saw them */
    boolean seen;         /* the hero sees or senses it now */
    int dir;              /* not seen, on this level: 0..7 = N NE E SE S SW W NW */
    boolean away;         /* on another level */
    d_level lev;          /* the level it is on */
};

/* bring the records up to date; returns how many there are */
extern int FDECL(wh_pets_update, (struct wh_petinfo **));
/* ACTION {"a":"pet","line":...}: "forget <id>", or "restore ..." after a load */
extern void FDECL(wh_pet_action, (const char *));

#endif /* WHPET_H */
