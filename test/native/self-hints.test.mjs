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
let s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '3' });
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
check('without a trouble a prayer at turn 100 fails, and says so', self().prayed === -1 && self().odds === 0, show());
await dbg('char hp 13');
check('13 of 60 at level 5 is not yet critical', !self().trouble, show());
await dbg('char hp 12');
check('12 of 60 (one fifth) is', self().trouble === 'hit', show());
await dbg('char hp 60');
await dbg('char hunger 100');
check('Hungry is a minor trouble: not reported', !self().trouble, show());
for (let i = 0; i < 400 && turn() <= 200; i++) await act({ a: 'search' });
await dbg('mon kill all');
await dbg('char hp 60');
await dbg('char hunger 100');
check('after turn 200 a prayer helps with it', !self().trouble && self().odds === 100, show());
await dbg('char hunger 900');
check('but without a trouble it still fails', self().odds === 0, show());
for (let i = 0; i < 400 && turn() <= 300; i++) await act({ a: 'search' });
await dbg('mon kill all');
await dbg('char hp 60');
await dbg('char hunger 900');
check('after turn 300 it is heard, credit or not', !self().trouble && self().odds === 100, show());
await dbg('char hunger 40');
check('a Valkyrie starts with no credit: heard every other time', self().odds === 50, show());
await dbg('char align 10');
check('Weak is reported; no prayer yet and turn 100 is past: it is sure to be heard', self().trouble === 'starving' && self().prayed === -1 && self().odds === 100, show());
await dbg('char prayer 0');
await dbg('char luck 0');
await dbg('char align 10');
await act({ a: 'pray' });
for (let i = 0; i < 8 && self().trouble; i++) await act({ a: 'search' });
check('a prayer that is heard clears it', !self().trouble, show());

// ---- when the hero last prayed, and the chance that a prayer now is heard
const rne = () => { let k = 1; while (k < 5 && Math.random() < 0.25) k++; return k; };
const rnz = (i) => { const t = (1000 + Math.floor(Math.random() * 1000)) * rne(); return Math.floor(Math.random() < 0.5 ? (i * t) / 1000 : (i * 1000) / t); };
const simulated = (since) => { let n = 0; for (let k = 0; k < 200000; k++) if (rnz(350) - since <= 200) n++; return (100 * n) / 200000; };
const last = (k) => s.events.findLast((e) => e.kind === k).data;
await dbg('char god on');
await dbg('char hunger 40');
await dbg('char align 10');
const first = self();
check('just after a prayer: some turns ago, and the odds of the timeout alone', first.prayed >= 3 && first.prayed < 40 && Math.abs(first.odds - simulated(first.prayed)) <= 2, `${show()} simulated ${simulated(first.prayed)}`);
for (let i = 0; i < 900 && self().prayed < 300; i++) { if (i % 50 === 49) await dbg('mon kill all'); await act({ a: 'search' }); if (last('STATUS').hunger >= -1) await dbg('char hunger 40'); }
await dbg('char hunger 40');
check('later: better odds, still those of the timeout', self().prayed >= 300 && self().odds > first.odds && Math.abs(self().odds - simulated(self().prayed)) <= 2, `${show()} simulated ${simulated(self().prayed)}`);
const before = self();
await dbg('char prayer 900');
check('the timeout itself is not looked at', self().odds === before.odds, show());
await dbg('char align 0');
check('no credit with the god: half the odds', Math.abs(self().odds - before.odds / 2) <= 1, show());
await dbg('char align -5');
check('a misdeed: prayer is sure to fail, nothing is pointed out', !self().trouble && self().odds === 0, show());
await dbg('char align 10');
await dbg('char luck -1');
check('bad luck: the same', !self().trouble, show());
await dbg('char luck 0');
check('and back', self().trouble === 'starving' && self().odds === before.odds, show());
// ---- the record is part of the save
await dbg('mon kill all');
const kept = self(), turnThen = last('STATUS').turn;
await s.type('S');
for (let i = 0; i < 6 && !s.exited; i++) { const r = s.lastBatch.findLast((e) => e.type === 'REQ'); if (!r) break; await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' })); }
s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_KEEP_DATA: '1' });
await s.start();
check('after loading the game: the same prayer, the same odds', self().prayed - kept.prayed === last('STATUS').turn - turnThen && Math.abs(self().odds - kept.odds) <= 1, `${JSON.stringify(kept)} -> ${show()}`);
await dbg('char hunger 40');
await dbg('level valley');
check('in Gehennom no prayer is answered: not reported', !self().trouble, show());

await s.close?.();
const bad = checks.filter((c) => !c).length;
console.log(`${checks.length - bad}/${checks.length} passed`);
process.exit(bad ? 1 : 0);
