#!/usr/bin/env node
/*
 * zh-CN lines with arguments the translation has to carry
 * (collvey/webhack-client#104): the pronouns of the nymph at the mirror, and
 * the name of what the hero sits on.
 *
 *   test/native/build.sh && node test/native/zh-lines.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6; i++) { const r = req(); if (!r || r.kind !== 'PROMPT_YN') break; evs = await answer('PROMPT_YN', { ch: 'y' }); }
  return evs;
}
const lines = (evs, id) => evs.filter((e) => e.kind === 'MESSAGE' && e.data.msgid === id).map((e) => e.data.text);
for (const line of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog']) await dbg(line);
const d = last('INTERACT');
const h = { x: d.hx, y: d.hy };
const dx = h.x < 60 ? 1 : -1;

// a nymph and the hero's mirror
let evs;
await dbg(`terrain ${h.x + dx} ${h.y} floor`);
await dbg('item add uncursed mirror');
const mirror = (await dbg('identify'), 'e');
let admires = [], takes = [];
// she may steal something and vanish before the mirror is shown to her: another nymph then
for (let i = 0; i < 8 && !admires.length; i++) {
  await dbg('mon kill water nymph');
  await dbg(`mon add water nymph 1 at ${h.x + dx} ${h.y} hostile`);
  evs = await s.type('a');
  if (req()?.kind === 'PROMPT_YN') evs = evs.concat(await answer('PROMPT_YN', { ch: mirror }));
  for (let k = 0; k < 3 && req()?.kind === 'PROMPT_YN'; k++) evs = evs.concat(await answer('PROMPT_YN', { ch: dx > 0 ? 'l' : 'h' }));
  admires = lines(evs, '%s admires %sself in your %s.');
  takes = lines(evs, '%s takes it!');
  if (!admires.length) { await dbg('item add uncursed mirror'); }
}
check('the nymph admires herself: no English pronoun, the mirror where it belongs', admires.length === 1 && /她自己/.test(admires[0]) && /镜子里/.test(admires[0]) && !/[A-Za-z]/.test(admires[0]), admires.join(' | '));
check('"She takes it!" is all Chinese', takes.length === 1 && /^她拿走了它/.test(takes[0]) && !/[A-Za-z]/.test(takes[0]), takes.join(' | '));

// what the hero sits on (last: a throne does things to whoever sits on it)
await dbg('mon kill water nymph');
await dbg(`terrain ${h.x} ${h.y} throne`);
evs = await s.send('a ' + JSON.stringify({ a: 'sit' }));
const sat = evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
check('"You sit on the opulent throne." names the throne in Chinese', sat.some((t) => /坐在了?华丽的王座上/.test(t)), sat.join(' | '));

const failed = checks.filter((ok) => !ok).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
