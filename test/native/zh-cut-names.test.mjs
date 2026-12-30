#!/usr/bin/env node
/*
 * Names are cut at a number of bytes: never in the middle of a Chinese
 * character. The question what to dip into has its space before a number. And
 * a hero who dies with exactly -1 hit points is shown with none.
 *
 *   test/native/build.sh && node test/native/zh-cut-names.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }
const answer = (s, kind, body) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: s.lastBatch.findLast((e) => e.type === 'REQ').id, ...body }));
const asks = (s) => s.lastBatch.findLast((e) => e.type === 'REQ')?.kind;
async function dbg(s, line) {
  await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 4 && asks(s) === 'PROMPT_YN'; i++) await answer(s, 'PROMPT_YN', { ch: 'y' });
}

for (const [role, name, whole] of [['valkyrie', '布伦希尔德', '布伦希尔德'], ['healer', '一二三四五六七八九十甲乙丙', '一二三四五六七八九十'], ['samurai', 'a一二三四五六七八九十甲', 'A一二三四五六七八九十']]) {
  const s = new Session({ WH_ROLE: role, WH_NAME: name, WH_LANG: 'zh-CN' });
  await s.start();
  const title = s.events.findLast((e) => e.kind === 'STATUS').data.title, shown = title.split(' the ')[0];
  check(`${name}: whole characters`, !title.includes('\uFFFD') && title.includes(' the ') && whole.startsWith(shown) && [...shown].length === [...whole].length, title.trim());
  await s.close();
}

const d = new Session({ WH_ROLE: 'healer', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await d.start();
await d.send('k 35');
await answer(d, 'GETLIN', { text: 'dip' });
await answer(d, 'PROMPT_YN', { ch: 'd' });
const asked = d.lastBatch.map((e) => e.data?.prompt ?? e.data?.q ?? e.data?.query ?? '').find((q) => q.includes('浸入')) ?? '';
check('a space before the number', asked.includes('将 4 瓶'), asked || d.lastBatch.map((e) => e.kind).join());
await d.close();

let last = [];
for (let hp = 1; hp <= 4; hp++) {
  const s = new Session({ WH_ROLE: 'healer', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
  await s.start();
  await dbg(s, 'mon kill all');
  await dbg(s, `char hp ${hp}`);
  const at = s.events.findLast((e) => e.kind === 'INTERACT').data;
  for (const dx of [1, -1]) {
    await dbg(s, `terrain ${at.hx + dx} ${at.hy} floor`);
    await dbg(s, `mon add sewer rat at ${at.hx + dx} ${at.hy} hostile`);
  }
  for (let i = 0; i < 60 && asks(s) !== 'PROMPT_YN'; i++) await s.type('s');
  last.push(s.events.findLast((e) => e.kind === 'STATUS').data.hp);
  await s.close();
}
check('a dead hero has no hit points', last.every((hp) => hp === 0), last.join(' '));

const bad = checks.filter((ok) => !ok).length;
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
