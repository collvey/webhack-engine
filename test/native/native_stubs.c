/* Symbols the WebAssembly toolchain's C library supplies for sys/share/unixtty.c
 * and that a plain host link lacks. The headless port never drives a terminal. */
short ospeed = 0;
int has_colors(void) { return 0; }
