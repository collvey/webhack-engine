#!/usr/bin/env node
/*
 * What a blind hero knows of the things underfoot: stepping on them the hero
 * feels them (invent.c look_here()), so INTERACT lists them in "here" and they
 * are the default target; out of reach of the floor nothing is known.
 *
 *   test/native/build.sh && node test/native/blind-underfoot.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
let s;
const interact = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
const objs = () => interact().here.filter((e) => e.k === 'obj');
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
async function act(a) {
  let evs = await s.send('a ' + JSON.stringify(a));
  let all = [...evs];
  for (let i = 0; i < 6 && req(); i++) {
    const r = req();
    evs = await s.send(JSON.stringify(r.kind === 'PROMPT_YN' ? { v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' } : { v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    all = all.concat(evs);
  }
  return all.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' | ');
}
const dbg = (line) => act({ a: 'debug', line });
const KEYS = { '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' };

/** A blindfolded hero puts these things on the next square, leaves it and steps on it again. */
async function step(things, before = null) {
  s = new Session({ WH_ROLE: 'samurai', WH_NAME: 'Tester', NETHACKOPTIONS: '!color,!autopickup,pettype:none', WH_SEED: '1' });
  await s.start();
  await s.type('s');
  const h = interact(), sq = h.adj.find((a) => a.k === 'floor');
  const x = h.hx + sq.dx, y = h.hy + sq.dy;
  const go = KEYS[`${sq.dx},${sq.dy}`], back = KEYS[`${-sq.dx},${-sq.dy}`];
  const key = async (k) => { await s.type(k); for (let i = 0; i < 4 && req(); i++) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req().kind, corr: req().id, selected: [] })); };
  await dbg('item equip blindfold');
  await key(go);
  for (const t of things) {
    const made = await dbg(`item add ${t}`);
    const letter = (made.match(/(?:^|\| )([a-zA-Z]) - /) || [])[1];
    if (!letter) throw new Error(`no letter for ${t}: ${made}`);
    await act({ a: 'drop', inv: letter });
  }
  await key(back);
  check('  off the square nothing is underfoot', objs().length === 0);
  if (before) await dbg(before);
  await key(go);
  const i = interact();
  check('  blind, on the square', i.blind === true && i.hx === x && i.hy === y, `${i.hx},${i.hy}`);
}

{
  await step(['dagger']);
  check('a dagger is felt, listed', objs().length === 1 && /dagger/.test(objs()[0].n), JSON.stringify(objs()));
  check('it is the default: pick it up', interact().def.at === 'here' && interact().def.slot === 'items' && interact().def.act === 'pickup', JSON.stringify(interact().def));
  await act({ a: 'pickup', ids: [objs()[0].id] });
  check('picked up: nothing left underfoot', objs().length === 0, JSON.stringify(objs()));
  await s.close();
}
{
  await step(['potion of healing', 'food ration']);
  const names = objs().map((o) => o.n);
  check('a pile: all of it', names.length === 2, JSON.stringify(names));
  check('a potion never seen has no colour', names.includes('a potion') || names.includes('potion'), JSON.stringify(names));
  await s.close();
}
{
  await step(['large box']);
  check('a box is the default: open it', interact().def.slot === 'container' && interact().def.act === 'loot', JSON.stringify(interact().def));
  await s.close();
}
{
  await step(['dagger'], 'item equip ring of levitation');
  check('levitating and blind: the floor is out of reach, nothing is known', interact().reach === false && objs().length === 0, JSON.stringify(interact().here));
  await s.close();
}

console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
