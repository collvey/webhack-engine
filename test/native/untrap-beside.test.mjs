#!/usr/bin/env node
/*
 * Disarming a trap on a neighbouring square with the mouse: the action
 * {"a":"untrap","dx":..,"dy":..}. It used to answer "You know of no traps
 * there." for every trap, because untrap() left the trap out of any action
 * chosen in the interface, not only of one about a box underfoot.
 *
 * Also: INTERACT offers #untrap only for the kinds that can be disarmed and
 * names the kind ("t"), also when an object or a corpse lies on the trap (then
 * with its name, "tn"), and a box underfoot is still checked on its own.
 *
 *   test/native/build.sh && node test/native/untrap-beside.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

// include/trap.h kinds; the ones #untrap can do something about
const KINDS = { 'arrow trap': 1, 'dart trap': 2, 'falling rock trap': 3, 'squeaky board': 4, 'bear trap': 5, 'land mine': 6, 'rolling boulder trap': 7, 'sleeping gas trap': 8, 'rust trap': 9, 'fire trap': 10, pit: 11, 'spiked pit': 12, hole: 13, 'trap door': 14, 'teleportation trap': 15, 'level teleporter': 16, web: 18, 'magic trap': 20, 'anti-magic field': 21, 'polymorph trap': 22 };
const CAN = new Set(['arrow trap', 'dart trap', 'squeaky board', 'bear trap', 'land mine', 'web']);

let s;
const interact = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
const textOf = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' | ');
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
/** An action; its questions are answered with `ch`. Returns the messages and the questions. */
async function act(a, ch = '\x1b') {
  let evs = await s.send('a ' + JSON.stringify(a));
  let all = [...evs];
  for (let i = 0; i < 6 && req(); i++) {
    if (req().kind === 'PROMPT_YN') { all.push({ kind: 'MESSAGE', data: { text: `[${req().data.q}]` } }); evs = await s.type(ch); }
    else evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req().kind, corr: req().id, selected: [] }));
    all = all.concat(evs);
  }
  return textOf(all);
}
const dbg = (line) => act({ a: 'debug', line }, 'y');
// a new game for each: a failed try can walk the hero onto the trap
// no pet: it would stand on the square, or carry the object off
async function begin() {
  s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', NETHACKOPTIONS: '!color,pettype:none' });
  await s.start();
  await s.type('s');
}

for (const [name, kind] of Object.entries(KINDS)) {
  await begin();
  const d = interact();
  // bare floor (S_room, lit or not): an object would hide the trap
  const { dx, dy } = d.adj.find((a) => a.k === 'floor' && (a.g === 2378 || a.g === 2379));
  await dbg(`trap ${d.hx + dx} ${d.hy + dy} ${name}`);
  const adj = interact().adj.find((a) => a.dx === dx && a.dy === dy);
  check(`${name}: a trap of kind ${kind}, #untrap ${CAN.has(name) ? 'offered' : 'not offered'}`, adj?.k === 'trap' && adj.t === kind && adj.acts.includes('untrap') === CAN.has(name), JSON.stringify(adj));
  const said = await act({ a: 'untrap', dx, dy });
  const want = name === 'squeaky board' ? /untrap with|anything to untrap/ : CAN.has(name) ? /disarm|remov|difficult|Whoops|stuck|web/i : /pit/.test(name) ? /filling the pit/ : /cannot disable that trap/;
  check(`${name}: the answer is about the trap`, want.test(said) && !/know of no traps|no door/.test(said), said);
  await s.close();
}

// something lies on the trap: the map shows that thing, the trap is still known
for (const [thing, name, kind] of [
  ['newt corpse', 'bear trap', 5], ['dagger', 'web', 18], ['newt corpse', 'teleportation trap', 15], ['dagger', 'pit', 11], ['boulder', 'bear trap', 5],
]) {
  await begin();
  const h = interact();
  const { dx, dy } = h.adj.find((a) => a.k === 'floor' && (a.g === 2378 || a.g === 2379));
  await dbg(`item add ${thing}`);
  const letter = new RegExp(`(?:^|\\| )([a-zA-Z]) - [^|]*${thing}`).exec(textOf(s.events))?.[1];
  if (letter) await act({ a: 'drop', inv: letter });
  await dbg(`terrain ${h.hx} ${h.hy} floor`); // off the stairs, where no trap can be
  await act({ a: 'move', dx, dy });
  const to = { dx: h.hx - interact().hx, dy: h.hy - interact().hy };
  const square = () => interact().adj.find((a) => a.dx === to.dx && a.dy === to.dy);
  await dbg(`trap ${h.hx} ${h.hy} ${name}`);
  const adj = square();
  const can = CAN.has(name) && thing !== 'boulder';
  check(`${name} under a ${thing}: named, #untrap ${can ? 'offered' : 'not offered'}`, adj?.k === (thing === 'boulder' ? 'boulder' : 'floor') && adj.t === kind && !!adj.tn && adj.acts.includes('untrap') === can, JSON.stringify(adj));
  const said = await act({ a: 'untrap', ...to });
  const want = thing === 'boulder' ? /boulder in your way/ : can ? /disarm|remov|difficult|Whoops|stuck|web/i : name === 'pit' ? /filling the pit/ : /cannot disable that trap/;
  check(`${name} under a ${thing}: the answer is about the trap`, want.test(said), said);
  await s.close();
}

// a box underfoot on a trap: checking the box leaves the trap alone (WebHack-Steam#35)
{
  await begin();
  await dbg('item add large box');
  const letter = /(?:^|\| )([a-zA-Z]) - (?:an? )?(?:\w+ )*large box/.exec(textOf(s.events))?.[1];
  const h = interact();
  await dbg(`terrain ${h.hx} ${h.hy} floor`); // off the stairs, where no trap can be
  await dbg(`trap ${h.hx} ${h.hy} bear trap`);
  await act({ a: 'drop', inv: letter });
  const here = interact().here;
  const box = here.find((e) => e.k === 'obj' && e.box);
  const trap = here.find((e) => e.k === 'trap');
  check('a box and a bear trap are underfoot', !!box && trap?.t === 5 && trap.acts.includes('untrap'), JSON.stringify(here.map((e) => e.n)));
  const said = await act({ a: 'untrap', ids: [box?.id] });
  check('checking the box is about the box only', /trap[s]? on the/.test(said) && !/bear trap/.test(said), said);
  const said2 = await act({ a: 'untrap', trap: true });
  check('disarming the trap underfoot is about the trap only', /bear trap/.test(said2) && !/box/.test(said2), said2);
}

await s.close();
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
