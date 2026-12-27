#!/usr/bin/env node
/*
 * SKILLS and the action "enhance" (protocol/skills.md).
 *
 *   test/native/build.sh && node test/native/skills.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function play(role, lang) {
  const s = new Session({ WH_ROLE: role, WH_NAME: 'Tester', WH_SEED: '3', ...(lang ? { WH_LANG: lang } : {}) });
  await s.start();
  const last = (k) => s.events.findLast((e) => e.kind === k)?.data;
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
  const skills = async () => { await s.send('l {"q":"skills"}'); return last('SKILLS'); };
  return { s, last, act, dbg: (line) => act({ a: 'debug', line }), skills };
}
const one = (d, k, n) => d.list.find((e) => e.k === k && (!n || e.n === n));

{
  const { s, last, act, dbg, skills } = await play('samurai');
  // a client that never asked gets the game's own menu
  await s.type('#');
  const line = s.lastBatch.findLast((e) => e.type === 'REQ');
  const ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: line.kind, corr: line.id, text: 'enhance' }));
  check('without a panel #enhance is the menu', ev.some((e) => /MENU/.test(e.kind)) && !last('SKILLS'), ev.map((e) => e.kind).join());
  const menu = s.lastBatch.findLast((e) => e.type === 'REQ');
  if (menu) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: menu.kind, corr: menu.id, selected: [] }));

  let d = await skills();
  const sword = () => one(d, 'weapon', 'long sword');
  check('points start at 0, the answer does not open the panel', d.points === 0 && d.open === false, JSON.stringify(d).slice(0, 200));
  check('long sword: Basic of Expert, in use, nothing practised', eq([sword().r, sword().max, sword().at, sword().from, sword().need, sword().can, sword().use], [2, 4, 20, 20, 80, false, true]), JSON.stringify(sword()));
  check('long sword: bonuses and slots of each level', eq(sword().lv, [[1, 0, -4, -2], [2, 1, 0, 0], [3, 2, 2, 1], [4, 3, 3, 2]]), JSON.stringify(sword().lv));
  check('two weapons', eq(one(d, 'two').lv, [[1, 0, -9, -3], [2, 1, -7, -1], [3, 2, -5, 0], [4, 3, -3, 1]]), JSON.stringify(one(d, 'two').lv));
  check('martial arts start at Basic', eq(one(d, 'hands').lv, [[2, 1, 3, 3], [3, 1, 4, 4], [4, 2, 5, 6], [5, 2, 6, 7]]), JSON.stringify(one(d, 'hands').lv));
  check('riding', eq(one(d, 'riding').lv.slice(0, 3), [[1, 0, -2, 0], [2, 1, -1, 0], [3, 1, 0, 1]].slice(0, one(d, 'riding').max)), JSON.stringify(one(d, 'riding').lv));
  check('a school without a known spell has no failure rate', d.list.filter((e) => e.k === 'spell').every((e) => e.sp || e.lv.every((l) => l.length === 2)));
  check('asking changes nothing', eq(await skills(), d));

  await act({ a: 'enhance', n: sword().id });
  check('a skill that is not ready is not advanced', eq(await skills(), d));
  await dbg('char level 5');
  await dbg('char practice 66');
  d = await skills();
  check('ready: 86 of 80 and 4 points', sword().can && sword().at === 86 && d.points === 4, JSON.stringify(sword()));
  const turn = last('STATUS').turn;
  const got = await act({ a: 'enhance', n: sword().id });
  check('advancing says so and takes no time', got.some((e) => e.kind === 'MESSAGE' && /skilled in long sword/.test(e.data.text)) && last('STATUS').turn === turn, got.map((e) => e.data?.text).join('|'));
  d = await skills();
  check('Skilled now, 2 points spent', sword().r === 3 && d.points === 2 && !sword().can && last('INTERACT').self.enhance === 0, JSON.stringify(sword()));
  await act({ a: 'enhance', n: 9999 });
  await act({ a: 'enhance' });
  check('a skill that is none is ignored', eq(await skills(), d));

  await s.type('#');
  const q = s.lastBatch.findLast((e) => e.type === 'REQ');
  const after = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: q.kind, corr: q.id, text: 'enhance' }));
  check('#enhance opens the panel now, in debug mode too', after.some((e) => e.kind === 'SKILLS' && e.data.open) && !after.some((e) => e.type === 'REQ'), after.map((e) => e.kind).join());
  await s.close?.();
}
{
  const { s, dbg, skills } = await play('wizard');
  let d = await skills();
  const attack = d.list.find((e) => e.k === 'spell' && e.sp);
  const fail = attack.lv.map((l) => l[2]);
  check('a Wizard: a known spell and its failure rate at each level, never rising', /force bolt/.test(d.list.map((e) => e.sp).join()) && fail.every((f, i) => f >= 0 && f <= 100 && (!i || f <= fail[i - 1])), JSON.stringify(attack));
  await dbg('char level 3');
  d = await skills();
  check('Wizard: every skill names itself and has a picture', d.list.every((e) => e.n && e.g > 0 && e.lv.length && e.lv.at(-1)[0] === e.max), JSON.stringify(d.list.map((e) => [e.n, e.g])));
  await s.close?.();
}
{
  const { s, act, dbg, skills } = await play('samurai', 'zh-CN');
  await dbg('char level 5');
  await dbg('char practice 66');
  const sword = (await skills()).list.find((e) => e.can);
  const got = (await act({ a: 'enhance', n: sword.id })).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
  check('zh-CN: the skill and the line are in Chinese', sword.n === '长剑' && got.includes('你的长剑更熟练了。'), `${sword.n} ${got.join('|')}`);
  await s.close?.();
}
const bad = checks.filter((c) => !c).length;
console.log(`${checks.length - bad}/${checks.length} passed`);
process.exit(bad ? 1 : 0);
