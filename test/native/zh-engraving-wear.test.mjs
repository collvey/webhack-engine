#!/usr/bin/env node
/*
 * A Chinese engraving wears off by whole characters. The engine used to rub out
 * single bytes, which left boxes and stray signs where a character had been.
 *
 *   test/native/build.sh && node test/native/zh-engraving-wear.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const TEXT = '勇者在此刻下他的名字愿后来的人平安走过这条长长的走廊';
const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
await s.start();
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, body) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...body }));
const texts = (from) => s.events.slice(from).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' ');
async function settle(text) {
  for (let i = 0; i < 12 && req(); i++) {
    if (req().kind === 'PROMPT_YN') await answer('PROMPT_YN', { ch: 'y' });
    else if (req().kind === 'GETLIN') await answer('GETLIN', { text });
    else break;
  }
}
const dbg = async (line) => { await s.send('a ' + JSON.stringify({ a: 'debug', line })); await settle(''); };
await dbg('char god on');
await dbg('mon kill all');
const n0 = s.events.findLast((e) => e.kind === 'INTERACT').data;
await dbg(`terrain ${n0.hx + 1} ${n0.hy} floor`);
await dbg(`terrain ${n0.hx + 2} ${n0.hy} floor`);
await s.type('l');
await s.type('E');
if (req()?.kind === 'PROMPT_YN') await answer('PROMPT_YN', { ch: '-' });
await settle(TEXT);

const seen = [];
for (let i = 0; i < 60; i++) {
  const n = s.events.length;
  await s.type('l'); await s.type('h');
  const m = /[“"]([^”"]*)[”"]/.exec(texts(n));
  if (m) seen.push(m[1]);
}
check('it is read again and again', seen.length > 10, String(seen.length));
check('no broken character', seen.every((t) => !t.includes('\uFFFD')), seen.find((t) => t.includes('\uFFFD')) ?? '');
const last = seen.at(-1) ?? '';
check('it wears off', last !== seen[0] && /\?/.test(last), last);
check('by whole characters', [...last].length <= [...TEXT].length, `${[...last].length} of ${[...TEXT].length}`);

const bad = checks.filter((ok) => !ok).length;
console.log(bad ? `${bad} FAILED` : 'all passed');
await s.close();
process.exit(bad ? 1 : 0);
