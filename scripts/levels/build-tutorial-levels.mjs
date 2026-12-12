#!/usr/bin/env node
/*
 * Compile the tutorial levels (dat/tut-1.des, dat/tut-2.des) and store them in
 * the preloaded data archives (sys/wasm/nhdat and sys/wasm/nhdat.zh-CN).
 * collvey/webhack-engine#44, tracker collvey/WebHack-Steam#84.
 *
 *   node scripts/levels/build-tutorial-levels.mjs            dry run: compile, convert, compare
 *   node scripts/levels/build-tutorial-levels.mjs --write    update both archives
 *   node scripts/levels/build-tutorial-levels.mjs --check    exit 1 unless the archives already
 *                                                            hold exactly what the .des files
 *                                                            compile to (CI runs this)
 *
 * Why a script: the archives are committed binaries and scripts/build-wasm.sh
 * does not compile levels. NetHack's own level compiler (util/lev_comp) does
 * the compiling here, built natively with the host C compiler (CC, default cc)
 * from the pre-generated parser in sys/share, so neither lex nor yacc is needed.
 *
 * Two things differ between a natively compiled .lev and what the WebAssembly
 * engine reads, and this script fixes both:
 *
 *   1. `long` is 8 bytes on a 64-bit host and 4 in wasm32. A .lev is a flat
 *      stream (util/lev_main.c write_maze): a version header of five longs,
 *      a long opcode count, then per opcode an int, and for SPO_PUSH a one-byte
 *      type followed by either a long or an int length plus that many bytes.
 *      narrowLongs() rewrites the stream with 4-byte longs.
 *   2. The version header carries sizes of engine structs as the *host*
 *      compiler sees them; the engine compares it with its own (check_version).
 *      The header is therefore copied from a level already in the archive.
 *
 * Both are verified on every run: the script also compiles dat/oracle.des and
 * dat/sokoban.des the same way and requires the result to be byte-identical to
 * the oracle.lev and soko*.lev members that ship in the archive.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readDlb, writeDlb } from '../i18n/dlb.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ARCHIVES = ['sys/wasm/nhdat', 'sys/wasm/nhdat.zh-CN'];
const SOURCES = ['dat/tut-1.des', 'dat/tut-2.des'];
const REFERENCE = ['dat/oracle.des', 'dat/sokoban.des']; // already shipped: proves the pipeline
const write = process.argv.includes('--write');
const check = process.argv.includes('--check');

// include/sp_lev.h: SPO_PUSH's position in `enum opcode_defs`, and the SPOVAR_* types.
const SPO_PUSH = (() => {
  const h = fs.readFileSync(path.join(root, 'include/sp_lev.h'), 'utf8');
  const body = h.slice(h.indexOf('SPO_NULL = 0'), h.indexOf('MAX_SP_OPCODES'));
  const names = body.replace(/\/\*[\s\S]*?\*\//g, '').split(',').map((n) => n.trim().split(/\s/)[0]).filter(Boolean);
  const at = names.indexOf('SPO_PUSH');
  if (at < 0) throw new Error('SPO_PUSH not found in include/sp_lev.h');
  return at;
})();
const SPOVAR_NULL = 0, SPOVAR_STRING = 2, SPOVAR_VARIABLE = 3;
const HEADER_LONGS = 5;

function buildCompiler(dir) {
  const cc = process.env.CC || 'cc';
  const exe = path.join(dir, process.platform === 'win32' ? 'lev_comp.exe' : 'lev_comp');
  const src = ['sys/share/lev_yacc.c', 'sys/share/lev_lex.c', 'util/lev_main.c', 'util/panic.c',
    'src/alloc.c', 'src/drawing.c', 'src/decl.c', 'src/monst.c', 'src/objects.c'];
  // -DNOMAIL as in scripts/build-wasm.sh: without it SCR_MAIL exists and every later object index shifts.
  execFileSync(cc, ['-w', '-O1', '-Iinclude', '-Isys/share', '-DNOTPARMDECL', '-DNOMAIL', '-o', exe, ...src],
    { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  const probe = path.join(dir, 'longsize.c');
  fs.writeFileSync(probe, '#include <stdio.h>\nint main(void){printf("%d",(int)sizeof(long));return 0;}\n');
  const probeExe = path.join(dir, process.platform === 'win32' ? 'longsize.exe' : 'longsize');
  execFileSync(cc, ['-o', probeExe, probe], { stdio: ['ignore', 'inherit', 'inherit'] });
  return { exe, longSize: Number(execFileSync(probeExe).toString()) };
}

function compile(exe, dir, desFiles) {
  const out = path.join(dir, 'out-' + path.basename(desFiles[0], '.des'));
  fs.mkdirSync(out, { recursive: true });
  execFileSync(exe, desFiles.map((f) => path.join(root, f)), { cwd: out, stdio: ['ignore', 'pipe', 'inherit'] });
  return Object.fromEntries(fs.readdirSync(out).filter((f) => f.endsWith('.lev'))
    .map((f) => [f, fs.readFileSync(path.join(out, f))]));
}

// Rewrite a .lev compiled with `longSize`-byte longs as one with 4-byte longs,
// with `header` (20 bytes) in place of its own version header.
function narrowLongs(buf, longSize, header) {
  const parts = [header];
  let pos = HEADER_LONGS * longSize;
  const long = () => {
    const v = longSize === 8 ? buf.readBigInt64LE(pos) : BigInt(buf.readInt32LE(pos));
    pos += longSize;
    if (v < -2147483648n || v > 2147483647n) throw new Error(`value ${v} does not fit a 32-bit long`);
    const b = Buffer.alloc(4);
    b.writeInt32LE(Number(v));
    parts.push(b);
    return Number(v);
  };
  const raw = (n) => { parts.push(buf.subarray(pos, pos + n)); pos += n; };
  const count = long();
  for (let i = 0; i < count; i++) {
    const opcode = buf.readInt32LE(pos);
    raw(4);
    if (opcode !== SPO_PUSH) continue;
    const type = buf.readInt8(pos);
    raw(1);
    if (type === SPOVAR_NULL) continue;
    if (type === SPOVAR_STRING || type === SPOVAR_VARIABLE) {
      const len = buf.readInt32LE(pos);
      raw(4);
      raw(len);
    } else {
      long();
    }
  }
  if (pos !== buf.length) throw new Error(`level stream not fully consumed (${pos} of ${buf.length} bytes)`);
  return Buffer.concat(parts);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webhack-levels-'));
let failed = false;
try {
  const { exe, longSize } = buildCompiler(tmp);
  console.log(`lev_comp built with ${process.env.CC || 'cc'} (host long = ${longSize} bytes)`);

  const first = readDlb(path.join(root, ARCHIVES[0]));
  const header = first.entries.find((e) => e.fname === 'oracle.lev').data.subarray(0, HEADER_LONGS * 4);

  // 1. Prove the pipeline on levels that already ship.
  const ref = compile(exe, tmp, REFERENCE);
  for (const [name, data] of Object.entries(ref)) {
    const shipped = first.entries.find((e) => e.fname === name);
    const same = shipped && Buffer.compare(shipped.data, narrowLongs(data, longSize, header)) === 0;
    console.log(`  reference ${name}: ${same ? 'identical to the shipped member' : 'DIFFERS from the shipped member'}`);
    if (!same) failed = true;
  }
  if (failed) throw new Error('the reference levels do not reproduce; not touching the archives');

  // 2. The tutorial levels.
  const levels = Object.entries(compile(exe, tmp, SOURCES))
    .map(([fname, data]) => ({ fname, data: narrowLongs(data, longSize, header) }));
  for (const l of levels) console.log(`  ${l.fname}: ${l.data.length} bytes`);

  for (const rel of ARCHIVES) {
    const file = path.join(root, rel);
    const arc = readDlb(file);
    const members = arc.entries.filter((e) => e.fname !== 'Directory').map((e) => ({ fname: e.fname, data: e.data }));
    let changed = false;
    for (const l of levels) {
      const at = members.findIndex((m) => m.fname === l.fname);
      if (at >= 0 && Buffer.compare(members[at].data, l.data) === 0) continue;
      changed = true;
      if (at >= 0) members[at] = l; else members.push(l);
    }
    if (!changed) { console.log(`${rel}: up to date`); continue; }
    if (check) { console.error(`${rel}: tutorial levels are missing or stale; run this script with --write`); failed = true; continue; }
    const out = writeDlb(members);
    // Read back: every member byte-identical to what was intended.
    const probe = path.join(tmp, 'readback');
    fs.writeFileSync(probe, out);
    const back = readDlb(probe).entries.filter((e) => e.fname !== 'Directory');
    const ok = back.length === members.length
      && members.every((m, i) => back[i].fname === m.fname && Buffer.compare(back[i].data, m.data) === 0);
    if (!ok) throw new Error(`${rel}: read-back verification failed`);
    if (write) { fs.writeFileSync(file, out); console.log(`${rel}: written (${members.length} members, ${out.length} bytes)`); }
    else console.log(`${rel}: would change (dry run; pass --write)`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
