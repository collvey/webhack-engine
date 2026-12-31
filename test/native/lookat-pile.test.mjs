#!/usr/bin/env node
/*
 * LOOKAT "objs" and "under" (protocol/look.md): every object on a square, top first, also on one that has gone out of
 * sight; and the stairs or the trap they lie on. Nothing where the hero cannot know.
 *
 *   test/native/build.sh && node test/native/lookat-pile.test.mjs
 */
import { Session, Game } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '1' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const hero = () => { const d = last('INTERACT'); return { x: d.hx, y: d.hy }; };
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  let all = [...evs];
  for (let i = 0; i < 6 && req(); i++) {
    const r = req();
    evs = await s.send(JSON.stringify(r.kind === 'PROMPT_YN' ? { v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' } : { v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    all = all.concat(evs);
  }
  return all;
}
const look = async (x, y) => (await s.send('l ' + JSON.stringify({ x, y }))).find((e) => e.kind === 'LOOKAT')?.data;
/** Make an object and drop it here. */
async function put(what) {
  const made = JSON.stringify(await dbg('item add ' + what));
  const letter = (made.match(/"([a-zA-Z]) - /) || [])[1];
  if (!letter) throw new Error(`no letter for ${what}: ${made.slice(0, 300)}`);
  await s.send('a ' + JSON.stringify({ a: 'drop', inv: letter }));
}

await dbg('mon kill all'); // the kitten would walk over the squares looked at
await s.type('s');
const g = new Game(s.events);
const h = hero();
// a floor square of the same room, two steps or more away on the hero's row
const away = [2, 3, -2, -3].map((d) => ({ x: h.x + d, y: h.y }))
  .find((p) => { const step = Math.sign(p.x - h.x); for (let x = h.x + step; x !== p.x + step; x += step) if (g.ch(x, p.y) !== '.') return false; return true; });
if (!away) throw new Error('no free floor beside the hero');

await put('3 apples');
let l;
await dbg(`tp ${away.x} ${away.y}`);
l = await look(h.x, h.y);
check('one object: a list of one', l.k === 'obj' && l.objs?.length === 1 && /3 apples/.test(l.objs[0].n), JSON.stringify(l));

await dbg(`tp ${h.x} ${h.y}`);
await put('dagger');
await put('scroll of light');
await dbg(`tp ${away.x} ${away.y}`);
l = await look(h.x, h.y);
check('three objects: all listed, the one shown first', l.objs?.length === 3 && /scroll/.test(l.objs[0].n) && /dagger/.test(l.objs[1].n) && /apples/.test(l.objs[2].n), JSON.stringify(l.objs));
check('each with its glyph, type, class and count', l.objs?.every((o) => o.g > 0 && o.otyp > 0 && o.c > 0 && o.q > 0 && o.id > 0) && l.objs[2].q === 3 && l.objs[0].g === l.g);
const empty = await look(away.x + Math.sign(h.x - away.x), h.y);
check('bare floor has no list', empty.k === 'terrain' && empty.objs === undefined, JSON.stringify(empty));

check('and the stairs under them', l.seen === true && l.under?.length === 1 && l.under[0].k === 'terrain' && /staircase/.test(l.under[0].n), JSON.stringify(l.under));

// a trap with a thing on it
await dbg(`tp ${away.x} ${away.y}`);
await put('candle');
await dbg(`tp ${h.x} ${h.y}`);
await dbg(`trap ${away.x} ${away.y} bear trap`);
l = await look(away.x, away.y);
check('a known trap under an object is told', l.objs?.length === 1 && l.under?.some((u) => u.k === 'trap' && /bear trap/.test(u.n)), JSON.stringify(l));

// out of sight: what the hero saw there
const far = (await dbg('map'), await s.type('s'), [...new Game(s.events).cells.values()].filter((c) => c.ch === '.' && Math.abs(c.x - h.x) > 25)[0]);
if (far) {
  await dbg(`tp ${far.x} ${far.y}`);
  l = await look(h.x, h.y);
  check('out of sight: still all of them, said to be from memory', l.k === 'obj' && l.seen === false && l.objs?.length === 3 && l.under?.length === 1, JSON.stringify(l));
  await dbg(`tp ${away.x} ${away.y}`);
} else check('a far floor square', false);

await s.close();
const ok = checks.every(Boolean);
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(ok ? 0 : 1);
