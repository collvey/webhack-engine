/* Native implementations of the functions the engine imports from
 * win/headless/headless_lib.js. Input comes from stdin, one item per line:
 *
 *   k <keycode>      a key (decimal), e.g. "k 104" for 'h'
 *   t <text>         each character of <text> as a key
 *   a <json>         an ACTION (WebHack-Steam#35), e.g. a {"a":"search"}
 *   l <json>         a LOOKAT query
 *   c <x> <y>        a map click answering getpos
 *   anything else    a raw line for a REQ (yn / getlin / menu answers are JSON
 *                    RESP lines and are passed through unchanged)
 *
 * At end of input the process exits with status 0: a test script is a finite
 * list of inputs and the engine's output up to that point is the result.
 * Before every read a NATIVE_WAIT event is printed, so that a driver can
 * also talk to the engine turn by turn.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WH_ACTION_KEYCODE 65536
#define WH_LOOKAT_KEYCODE 65537
#define WH_CLICK_KEYCODE_BASE 0x20000

static char pending_text[4096];
static size_t pending_at = 0;
static char *pending_json = 0;

static char *
dupstr(const char *s)
{
    char *r = (char *) malloc(strlen(s) + 1);

    strcpy(r, s);
    return r;
}

static char *
next_line(void)
{
    static char buf[65536];
    size_t n;

    /* tell an interactive driver (lib.mjs Session) that the engine now waits */
    fputs("{\"v\":1,\"type\":\"EVENT\",\"kind\":\"NATIVE_WAIT\",\"data\":{}}\n", stdout);
    fflush(stdout);
    if (!fgets(buf, sizeof buf, stdin)) {
        fflush(stdout);
        exit(0);
    }
    n = strlen(buf);
    while (n && (buf[n - 1] == '\n' || buf[n - 1] == '\r'))
        buf[--n] = '\0';
    return buf;
}

int
headless_wait_for_input_blocking(void)
{
    char *line;

    fflush(stdout);
    for (;;) {
        if (pending_text[pending_at])
            return (unsigned char) pending_text[pending_at++];
        line = next_line();
        if (!strncmp(line, "k ", 2))
            return atoi(line + 2);
        if (!strncmp(line, "t ", 2)) {
            strncpy(pending_text, line + 2, sizeof pending_text - 1);
            pending_at = 0;
            continue;
        }
        if (!strncmp(line, "a ", 2) || !strncmp(line, "l ", 2)) {
            if (pending_json)
                free(pending_json);
            pending_json = dupstr(line + 2);
            return line[0] == 'a' ? WH_ACTION_KEYCODE : WH_LOOKAT_KEYCODE;
        }
        if (!strncmp(line, "c ", 2)) {
            int x = 0, y = 0;

            sscanf(line + 2, "%d %d", &x, &y);
            return WH_CLICK_KEYCODE_BASE + (y << 8) + x;
        }
        /* blank lines and comments are skipped */
    }
}

static char *
take_json(void)
{
    char *r = pending_json;

    pending_json = 0;
    return r;
}

char *headless_take_action_json(void) { return take_json(); }
char *headless_take_lookat_json(void) { return take_json(); }

char *
headless_read_line_blocking(void)
{
    fflush(stdout);
    return dupstr(next_line());
}
