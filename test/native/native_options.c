/* test/native: character options from the environment, standing in for
 * Module.characterOptions (winheadless.c apply_character_options_from_js).
 *
 *   WH_NAME, WH_ROLE, WH_RACE, WH_GENDER, WH_ALIGN   as the client sends them
 *   WH_GAME_MODE=first-time|classic                  default classic
 *   WH_TUTORIAL=1                                    a tutorial game
 *   WH_LANG=zh-CN                                    the game text language
 *   WH_SEED=<n>                                      the random numbers start from n (wasm_stubs.c)
 *   WH_VANILLA_MAPS=1                                levels as the original makes them
 *   WH_DEMO_LEVELS=<n>                               the main dungeon ends at level n (whdemo.c)
 *   WH_BLIND=1                                       the "blind" option (Zen conduct)
 */
#include "hack.h"
#include "whexplore.h"
#include "whtutorial.h"

int
wh_native_character_options(void)
{
    const char *s;
    int idx;

    if ((s = getenv("WH_NAME")) != 0 && *s) {
        (void) strncpy(plname, s, PL_NSIZ - 1);
        plname[PL_NSIZ - 1] = '\0';
        trim_cut_char(plname);
    }
    if ((s = getenv("WH_ROLE")) != 0 && (idx = str2role(s)) != ROLE_NONE)
        flags.initrole = idx;
    if ((s = getenv("WH_RACE")) != 0 && (idx = str2race(s)) != ROLE_NONE)
        flags.initrace = idx;
    if ((s = getenv("WH_GENDER")) != 0 && (idx = str2gend(s)) != ROLE_NONE) {
        flags.initgend = idx;
        flags.female = (idx == 1);
    }
    if ((s = getenv("WH_ALIGN")) != 0 && (idx = str2align(s)) != ROLE_NONE)
        flags.initalign = idx;
    s = getenv("WH_GAME_MODE");
    flags.beginner = (s && !strcmp(s, "first-time")) ? 1 : 0;
    wizard = FALSE, discover = FALSE;
    if ((s = getenv("WH_TUTORIAL")) != 0 && *s == '1')
        wh_tutorial = TRUE;
    u.uroleplay.blind = ((s = getenv("WH_BLIND")) != 0 && *s == '1') ? TRUE : FALSE;
    wh_vanilla_maps = ((s = getenv("WH_VANILLA_MAPS")) != 0 && *s == '1') ? TRUE : FALSE;
    if ((s = getenv("WH_LANG")) != 0 && *s)
        nhi18n_set_language(!strcmp(s, "zh-CN") ? LANG_ZH_CN : LANG_EN);
    return 1;
}
