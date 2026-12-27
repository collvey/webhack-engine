#!/usr/bin/env node
/*
 * INTERACT self.enhance and self.trouble (protocol/self.md): a skill that can
 * be advanced, and the major trouble a prayer would fix.
 *
 *   test/native/build.sh && node test/native/self-hints.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '3' });
await s.start();
const self = () => s.events.findLast((e) => e.kind === 'INTERACT').data.self;
const msgs = (ev) => ev.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.msgid + ' | ' + e.data.text);
const act = async (o) => {
  let ev = await s.send('a ' + JSON.stringify(o)), all = [...ev];
  for (let i = 0; i < 8 && !s.exited; i++) {
    const req = ev.findLast((e) => e.type === 'REQ');
    if (!req) break;
    ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: 'y' }));
    all = all.concat(ev);
  }
  return all;
};
const dbg = (line) => act({ a: 'debug', line });
const show = () => JSON.stringify(self());

check('a new game: nothing to advance, no trouble', self().enhance === 0 && !('trouble' in self()), show());

const up = msgs(await dbg('char level 2'));
check('gaining a level alone advances nothing and says nothing of skills', self().enhance === 0 && !up.some((m) => /confident/.test(m)), up.join(' ~ '));
await dbg('char level 1');
await dbg('char practice 200');
check('practice without a free slot is not enough', self().enhance === 0, show());
const got = msgs(await dbg('char level 5'));
check('practice and slots: the skill can be advanced', self().enhance === 1, show());
check('the game says so at that moment', got.some((m) => /more confident in your %sskills\./.test(m)), got.join(' ~ '));

await dbg('mon kill all');
await dbg('char hpmax 60');
await dbg('char hp 12');
check('in the first 100 turns prayer cannot work: not reported', !self().trouble, show());
const turn = () => s.events.findLast((e) => e.kind === 'STATUS').data.turn;
for (let i = 0; i < 400 && turn() <= 100; i++) await act({ a: 'search' });
await dbg('char hpmax 60');
await dbg('char hp 60');
check('full health: no trouble', !self().trouble, show());
await dbg('char hp 13');
check('13 of 60 at level 5 is not yet critical', !self().trouble, show());
await dbg('char hp 12');
check('12 of 60 (one fifth) is', self().trouble === 'hit', show());
await dbg('char hp 60');
await dbg('char hunger 100');
check('Hungry is a minor trouble: not reported', !self().trouble, show());
await dbg('char hunger 40');
check('Weak is reported', self().trouble === 'starving', show());
await dbg('char prayer 0');
await dbg('char luck 0');
await dbg('char align 10');
await act({ a: 'pray' });
for (let i = 0; i < 8 && self().trouble; i++) await act({ a: 'search' });
check('a prayer that is heard clears it', !self().trouble, show());
await dbg('char hunger 40');
await dbg('level valley');
check('in Gehennom no prayer is answered: not reported', !self().trouble, show());

await s.close?.();
const bad = checks.filter((c) => !c).length;
console.log(`${checks.length - bad}/${checks.length} passed`);
process.exit(bad ? 1 : 0);
