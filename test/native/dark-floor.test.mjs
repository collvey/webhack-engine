#!/usr/bin/env node
/*
 * Unlit floor the hero has walked is still on the map after coming back to a
 * level and after reading a save. The clients leave "color" off, and
 * reglyph_darkroom() then made solid rock of all remembered dark floor.
 *
 *   test/native/build.sh && node test/native/dark-floor.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
/** As in the browser: nothing turns "color" on there, while here TERM might. */
const env = { NETHACKOPTIONS: '!color', WH_ROLE: 'rogue', WH_RACE: 'human', WH_NAME: 'Dark' };
const DARK = 2379; // S_darkroom

const answer = async (s, ev) => {
  for (let i = 0; i < 8 && !s.exited; i++) {
    const q = ev.findLast((e) => e.type === 'REQ');
    if (!q && ev.findLast((e) => e.kind === 'GETPOS')?.data.active) { ev = await s.send('k 27'); continue; }
    if (!q) break;
    ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: q.kind, corr: q.id, ch: 'y' }));
  }
};
const debug = async (s, line) => answer(s, await s.send('a ' + JSON.stringify({ a: 'debug', line })));
const level = (s) => s.events.findLast((e) => e.kind === 'MAP_FRAME' && e.data.level)?.data.level;
/** What the map of the level the hero is on shows: "x,y" -> glyph. A square that is not in it is blank. */
const map = (s) => {
  const g = new Map(); let k = '';
  for (const e of s.events) {
    if (e.kind !== 'MAP_FRAME' || !e.data.cells) continue;
    const l = e.data.level && JSON.stringify([e.data.level.branch, e.data.level.dlevel]);
    if (l && l !== k) { k = l; g.clear(); }
    for (const c of e.data.cells) g.set(`${c.x},${c.y}`, c.glyph);
  }
  return g;
};
const dark = (s) => [...map(s)].filter(([, v]) => v === DARK).map(([k]) => k);
/** Of the squares `was`, those that are blank now. */
const lost = (s, was) => { const g = map(s); return was.filter((k) => !g.has(k)).length; };

// A game with an unlit Mines level: which levels are lit is up to the dice.
let s, was = [], depth = 0;
for (let game = 0; game < 20 && was.length < 25; game++) {
  if (s) await s.close();
  s = new Session({ ...env, WH_SEED: String(game + 1) });
  await s.start();
  await debug(s, 'level minetn');
  const town = level(s).depth;
  await debug(s, 'char hp 900');
  for (const d of [town + 2, town + 1, town - 1]) {
    await debug(s, `level ${d}`);
    for (const c of 'HJLKYBUNHBJNLUKYHJLKBNUY'.repeat(2)) await answer(s, await s.send(`k ${c.charCodeAt(0)}`)); // run about
    depth = level(s).depth;
    was = dark(s);
    if (was.length >= 25) break;
  }
  if (was.length < 25) continue;
  await debug(s, 'level 1');
  if (level(s).depth !== 1) was = []; // something keeps the hero here (a prompt, a trap): another game
}
check('an unlit level to walk on', was.length >= 25, `${was.length} squares of dark floor, depth ${depth}`);

await debug(s, 'level minetn'); // into the Mines again
await debug(s, `level ${depth}`);
check('dark floor is remembered on coming back to a level', level(s).depth === depth && lost(s, was) === 0, `${lost(s, was)} of ${was.length} lost`);

was = dark(s).concat(was);
await answer(s, await s.send('k 83')); // S, yes
await s.close();
const r = new Session({ ...env, WH_KEEP_DATA: '1' });
await r.start();
check('dark floor is remembered after reading the save', level(r)?.depth === depth && lost(r, was) === 0, `${lost(r, was)} of ${was.length} lost, depth ${level(r)?.depth}`);
await r.close();

const bad = checks.filter((ok) => !ok).length;
console.log(`\n${checks.length - bad}/${checks.length} checks passed`);
process.exit(bad ? 1 : 0);
