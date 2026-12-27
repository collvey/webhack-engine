#!/usr/bin/env node
/*
 * MAP_FRAME.built (protocol/buildings.md): walls and doors as they stand.
 *
 *   test/native/build.sh && node test/native/buildings.test.mjs
 *
 * What a frame says about a wall must not change while the hero explores, and
 * must be what the whole level says once all of it is shown.
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const LEVELS = ['', 'oracle', 'minetn', 'bigrm', 'castle', 'medusa', 'sokoban'];
let changed = 0, wrong = 0, squares = 0, frames = 0, bare = 0, unseen = 0, heroUnder = 0, sizes = 0, junctions = 0, piers = 0, flips = 0;
const notes = [], kept = [];
for (const [n, name] of LEVELS.entries()) {
  const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: String(n + 1) });
  await s.start();
  const dbg = async (line) => {
    await s.send('a ' + JSON.stringify({ a: 'debug', line }));
    for (let i = 0; i < 6; i++) {
      const r = s.lastBatch.findLast((e) => e.type === 'REQ');
      if (r?.kind !== 'PROMPT_YN') break;
      await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: r.id, ch: 'y' }));
    }
  };
  if (name) await dbg('level ' + name);
  let last = s.events.length, size = null;
  const seen = new Map(), glyphs = new Map();
  const read = (full) => {
    const list = s.events.slice(last).filter((e) => e.kind === 'MAP_FRAME');
    last = s.events.length;
    for (const { data: f } of list) {
      frames++;
      const b = f.built;
      if (!b || b.walls.length !== 21 || b.walls.some((r) => r.length !== 80)) { bare++; continue; }
      if (size && size !== b.size.join()) sizes++;
      size = b.size.join();
      const cells = new Map(f.cells.map((c) => [c.x + ',' + c.y, c]));
      if (!b.under.some(([x, y]) => x === f.hero.x && y === f.hero.y)) heroUnder++;
      b.walls.forEach((r, y) => [...r].forEach((c, x) => {
        if (c === '.') return;
        const k = x + ',' + y, cell = cells.get(k);
        if (!cell || cell.ch === ' ') unseen++;
        if (!full && cell && !b.under.some(([ux, uy]) => ux === x && uy === y)) { if (glyphs.has(k) && glyphs.get(k) !== cell.glyph) flips++; glyphs.set(k, cell.glyph); }
        if (seen.has(k) && seen.get(k) !== c) { full ? wrong++ : changed++; notes.push(`${name || 'level 1'} ${k}: ${seen.get(k)} -> ${c}`); }
        if (!full) seen.set(k, c);
      }));
    }
  };
  // look at the level from many squares; a debug teleport takes no game time, so nobody digs or breaks a door meanwhile
  let r = n * 7919 + 1;
  const rnd = (m) => (r = (r * 1103515245 + 12345) % 2147483648) % m;
  for (let i = 0; i < 150; i++) { await dbg(`tp ${1 + rnd(78)} ${1 + rnd(20)}`); if (i % 10 === 0) await s.type('s'); read(false); }
  await dbg('fullmap on'); await s.type('s'); read(true);
  squares += seen.size; kept.push(`${name || 'level 1'} ${seen.size}`);
  for (const c of seen.values()) { const v = parseInt(c, 32) & 15; if ([7, 11, 13, 14, 15].includes(v)) junctions++; if (!v) piers++; }
}
check('every frame has 21 rows of 80 squares', bare === 0, `${frames} frames`);
check('a wall or door stays what it was when first shown', changed === 0, `${squares} squares (${kept.join(', ')}); ${notes.slice(0, 6).join('; ')}`);
check('and is the same with the whole level shown', wrong === 0, `${wrong}`);
check('the levels had junctions, and walls whose symbol did change', junctions > 0 && flips > 0, `${junctions} junctions, ${piers} walls standing alone, ${flips} changes of symbol`);
check('the size of the level\'s buildings stays the same', sizes === 0);
check('nothing the map does not show is listed', unseen === 0, `${unseen}`);
check('the ground under the hero is given', heroUnder === 0, `${heroUnder} frames without`);
console.log(checks.every(Boolean) ? 'all passed' : 'FAILED');
process.exit(checks.every(Boolean) ? 0 : 1);
