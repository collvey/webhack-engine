/* Native stand-in for <emscripten.h>, used only by test/native/build.sh.
 * The engine's JavaScript snippets (EM_ASM) do nothing here and yield 0;
 * what the engine imports from win/headless/headless_lib.js is implemented
 * in C by test/native/native_lib.c. */
#ifndef WEBHACK_NATIVE_EMSCRIPTEN_H
#define WEBHACK_NATIVE_EMSCRIPTEN_H
#define EM_ASM(...) ((void) 0)
#define EM_ASM_INT(...) (0)
#define EMSCRIPTEN_KEEPALIVE
#endif
