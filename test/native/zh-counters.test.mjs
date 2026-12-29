#!/usr/bin/env node
/*
 * A number in front of a thing has its counter word in Chinese ("20 块石头"),
 * and a space in front of it where the name stands in a sentence. The client
 * takes these words off again: webhack-client src/services/counters.ts.
 *
 *   test/native/build.sh && node test/native/zh-counters.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await s.start();
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
async function dbg(line) {
  const n = s.events.length;
  await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6 && req()?.kind === 'PROMPT_YN'; i++) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req().id, ch: 'y' }));
  return s.events.slice(n).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' ');
}
const all = async (keys) => { const n = s.events.length; for (const k of keys) await s.type(k); return s.events.slice(n).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' '); };
for (const l of ['char god on', 'mon kill all', 'mon kill kitten', 'mon kill little dog']) await dbg(l);

let rocks;
for (const [wish, zh] of [
  ['3 uncursed arrows', '3 支'], ['3 uncursed daggers', '3 把'], ['3 uncursed food rations', '3 份'], ['3 uncursed eggs', '3 枚'],
  ['2 uncursed newt corpses', '2 具'], ['3 uncursed apples', '3 个'], ['2 uncursed tallow candles', '2 根'], ['2 uncursed potions of water', '2 瓶'],
  ['3 uncursed scrolls of light', '3 张'], ['3 gold pieces', '3 枚金币'], ['3 uncursed rubies', '3 颗'], ['5 uncursed rocks', '5 块'],
]) {
  const t = await dbg('item add ' + wish);
  check(wish, t.includes(zh), t);
  if (/rocks/.test(wish)) rocks = /([a-zA-Z]) - /.exec(t)[1];
}
const one = await dbg('item add uncursed apple');
check('a single thing has no counter', !/1 个/.test(one), one);

const drop = await all(['d', rocks]);
check('a space between the sentence and the number', /[一-鿿] 5 块/.test(drop), drop);

const bad = checks.filter((ok) => !ok).length;
console.log(bad ? `${bad} FAILED` : 'all passed');
await s.close();
process.exit(bad ? 1 : 0);
