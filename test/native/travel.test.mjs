#!/usr/bin/env node
/*
 * A click on the map: the action "travel" (protocol/travel.md). The game's own
 * travel decides what can be crossed.
 *
 *   test/native/build.sh && node test/native/travel.test.mjs
 *
 * Squares are those of dat/tut-1.des.
 */
import { startWalk, OFF, ESC } from './tutorial-walker.mjs';

const w = await startWalk('valkyrie');
const { check, send, type, pos, interact } = w;
const key = (p) => `${p.x},${p.y}`;
const last = (kind) => w.s.events.filter((e) => e.kind === kind).at(-1)?.data;
const req = () => w.s.lastBatch.findLast((e) => e.type === 'REQ');
let first = true;
async function dbg(line) {
  await send('a ' + JSON.stringify({ a: 'debug', line: line.replace(/<(\d+),(\d+)>/g, (_, x, y) => `${+x + OFF} ${+y + OFF}`) }));
  for (let i = 0; i < 4 && req(); i++) await type(first ? 'y' : ESC);
  first = false;
}
/** Click a square: every square the hero was on until the walk was over. */
let paths = [];
async function click(x, y) {
  const been = [key(pos())];
  paths = [];
  for (let i = 0; i < 120; i++) {
    const p = pos();
    await send('a ' + JSON.stringify({ a: 'travel', dx: x - p.x, dy: y - p.y, ...(i ? {} : { fresh: 1 }) }));
    if (key(pos()) !== been.at(-1)) been.push(key(pos()));
    const t = w.s.lastBatch.findLast((e) => e.kind === 'TRAVEL')?.data;
    if (!t) { been.push('no TRAVEL'); break; }
    if (!t.on) return been;
    paths.push(t.path.map(([a, b]) => `${a - OFF},${b - OFF}`));
  }
  been.push('no end');
  return been;
}
const at = (x, y) => w.shown(x, y);
const has = (re) => (last('INVENTORY')?.items ?? []).some((i) => re.test(i.text ?? i.name ?? ''));
const row = (from, to, y) => { const r = []; for (let x = from; x !== to + Math.sign(to - from); x += Math.sign(to - from)) r.push(`${x},${y}`); return r; };

// --- a plain room
await dbg('tp <6,3>');
let been = await click(12, 3);
check('across a room, a step per action', been.length === 7 && been.at(-1) === '12,3', been.join(' '));
check('the way still to go is told', paths[0]?.length === 5 && paths[0].at(-1) === '12,3', JSON.stringify(paths[0]));
been = await click(12, 3);
check('the own square: nothing', been.length === 1);

// --- traps
await dbg('tp <6,3>');
await dbg('trap <9,3> pit');
been = await click(12, 3);
check('around a known trap', been.at(-1) === '12,3' && !been.includes('9,3'), been.join(' '));
for (const y of [1, 2, 4, 5]) await dbg(`terrain <9,${y}> wall`);
been = await click(6, 3);
check('a trap that fills the only way: up to it', been.at(-1) === '10,3', been.join(' '));
been = await click(9, 3);
check('a trap that is clicked: into it', been.at(-1) === '9,3', been.join(' '));

// --- the boulder of lesson 13
await dbg('tp <25,13>');
been = await click(25, 12);
check('a boulder that is clicked is pushed', been.at(-1) === '25,12', been.join(' '));
been = await click(26, 11);
check('at the crossing a slant passes it', been.join(' ') === '25,12 26,11', been.join(' '));
await dbg('tp <25,10>');
been = await click(25, 12);
check('a boulder in the straight way: around it', been.join(' ') === '25,10 26,11 25,12', been.join(' '));
await dbg('tp <25,10>');
await dbg('terrain <26,11> wall');
been = await click(25, 12);
check('one that fills the only way is not pushed: the walk stops in front of it', been.join(' ') === '25,10' && at(25, 11) !== '.', been.join(' '));

// --- lava (47..49,13..14) without and with levitation
await dbg('tp <48,10>');
been = await click(48, 15);
check('lava, on foot: to its edge', been.at(-1) === '48,12' && last('STATUS').hp > 0, been.join(' '));
been = await click(48, 14);
check('and never into it from afar', been.at(-1) === '48,12', been.join(' '));
await dbg('tp <48,10>');
been = await click(48, 13);
check('the lava itself clicked from afar: beside it', been.at(-1).split(',')[1] === '12', been.join(' '));
await dbg('item equip uncursed ring of levitation');
check('(floating)', w.s.events.some((e) => e.kind === 'MESSAGE' && /float/.test(e.data.text)));
been = await click(48, 15);
check('levitating: straight across', been.at(-1) === '48,15' && been.includes('48,13') && been.includes('48,14'), been.join(' '));
been = await click(48, 13);
check('levitating: onto it when it is clicked', been.at(-1) === '48,13', been.join(' '));
await click(48, 11);
await type('R');
for (let i = 0; i < 3 && req(); i++) await type(ESC);

// --- doors: an open one is entered and left straight, a closed one is opened by a click on it
await dbg('tp <48,8>');
await dbg('terrain <48,9> wall'); await dbg('terrain <47,9> wall'); await dbg('terrain <49,9> wall');
await dbg('terrain <48,9> door:open');
been = await click(49, 10);
check('through an open door to the square around the corner', been.at(-1) === '49,10' && been.includes('48,9') && been.includes('48,10'), been.join(' '));
await click(48, 9);
been = await click(49, 8);
check('out of a door to a slanted square', been.join(' ') === '48,9 48,8 49,8', been.join(' '));

// --- a click is an order: what does not let the hero in is tried, and the game says so
const said = (re) => w.s.lastBatch.some((e) => e.kind === 'MESSAGE' && re.test(e.data.text));
await dbg('tp <25,11>');
been = await click(24, 11);
check('iron bars beside the hero: the game says why not', been.length === 1 && said(/cannot pass through the bars/), JSON.stringify(w.s.lastBatch.map((e) => e.data?.text).filter(Boolean)));
await type('h');
check('(the option itself stays off)', !said(/cannot pass/));
await dbg('terrain <26,11> floor');
await dbg('tp <27,11>');
been = await click(24, 11);
check('iron bars from afar: up to them and against them', /^25,1[012]$/.test(been.at(-1)) && said(/cannot pass through the bars/), been.join(' '));
await dbg('tp <6,1>');
been = await click(6, 0);
check('a wall', been.length === 1 && said(/It's a wall/), been.join(' '));

// --- nothing known there
await dbg('tp <48,11>');
been = await click(60, 1);
check('a square never seen: towards it', been.length > 1 && been.at(-1) !== 'no end', been.join(' '));

await w.s.close();
const ok = w.checks.every((k) => k.ok);
console.log(`\n${w.checks.filter((k) => k.ok).length}/${w.checks.length} checks passed`);
process.exit(ok ? 0 : 1);
