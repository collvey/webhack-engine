#!/usr/bin/env node
/*
 * A blow that changes nothing on the map's picture still sends a map frame,
 * because the frame carries the hurt monsters' hit points ("mons"): without
 * it a client shows no health bar, no damage number and no hit effect for a
 * monster that stays where it is (collvey/webhack-client#127).
 *
 *   test/native/build.sh && node test/native/hurt-frame.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6; i++) { const r = req(); if (!r || r.kind !== 'PROMPT_YN') break; evs = await answer('PROMPT_YN', { ch: 'y' }); }
  return evs;
}
for (const line of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog', 'char level 14', 'char luck 10']) await dbg(line);
const d = last('INTERACT');
const h = { x: d.hx, y: d.hy };
const dx = h.x < 60 ? 1 : -1;
await dbg(`terrain ${h.x + dx} ${h.y} floor`);
await dbg(`mon add sewer rat 1 at ${h.x + dx} ${h.y} asleep`);
await dbg(`mon set ${h.x + dx} ${h.y} hp 500`);

let hits = 0, framed = 0, quiet = 0, hp = 500;
const seen = [];
for (let i = 0; i < 12; i++) {
  let evs = await s.type('F');
  evs = evs.concat(await s.type(dx > 0 ? 'l' : 'h'));
  const hit = evs.some((e) => e.kind === 'MESSAGE' && e.data.msgid === 'You %s %s%s');
  const frames = evs.filter((e) => e.kind === 'MAP_FRAME');
  const rat = frames.at(-1)?.data.mons?.find((m) => m.x === h.x + dx && m.y === h.y);
  if (hit) { hits++; if (rat && rat.hp < hp) framed++; }
  else if (!frames.length) quiet++;
  if (rat) { seen.push(rat.hp); hp = rat.hp; }
}
check('the hero hits the monster several times', hits >= 3, `${hits} hits in 12 attacks`);
check('every hit is followed by a frame with the monster\'s lower hit points', framed === hits, `${framed} of ${hits}; hp seen ${seen.join(' ')}`);
// nothing changed: no frame for its own sake
const idle = await s.type('i');
check('a key that changes nothing sends no map frame', !idle.some((e) => e.kind === 'MAP_FRAME'));
await s.type('\x1b');

const failed = checks.filter((ok) => !ok).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
