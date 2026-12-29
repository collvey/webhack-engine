#!/usr/bin/env node
/*
 * collvey/webhack-engine#47: every engraving of the tutorial levels, and the
 * tutorial's own messages, have a zh-CN translation, and the engine shows it.
 *
 *   test/native/build.sh && node test/native/tutorial-zh.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Session } from './lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

// 1. The catalog covers every engraving in the level files.
const header = fs.readFileSync(path.join(root, 'src/nhi18n_catalog.h'), 'utf8');
const texts = [];
for (const f of ['dat/tut-1.des', 'dat/tut-2.des'])
  for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/^ENGRAVING:\([^)]*\),burn,"([^"]*)"/gm)) texts.push(m[1]);
const missing = texts.filter((t) => !header.includes(`{ "${t}", `));
check(`all ${texts.length} engravings are in the zh-CN catalog`, missing.length === 0, missing.join(' | '));

// 2. The engine shows them translated, and only in a tutorial game's language.
async function firstMessages(env) {
  const s = new Session({ WH_TUTORIAL: '1', WH_ROLE: 'valkyrie', WH_NAME: 'Tester', ...env });
  const evs = await s.start();
  await s.close();
  return evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data);
}
const zh = await firstMessages({ WH_LANG: 'zh-CN' });
check('zh-CN: the first engraving is read in Chinese', zh.some((m) => m.text.includes('用方向键或 h j k l 移动')), zh.map((m) => m.text).join(' | '));
const en = await firstMessages({});
check('English is unchanged', en.some((m) => m.text.includes('Move around with the arrow keys or h j k l')));

// 3. A word put into a sentence is worded for that sentence: the engraving, the boulder.
check('zh-CN: how the engraving was made', zh.some((m) => m.text === '这里的地面上有烧刻出来的文字。'));
{
  const s3 = new Session({ WH_TUTORIAL: '1', WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN' });
  await s3.start();
  await s3.send('a ' + JSON.stringify({ a: 'debug', line: 'tp 28 16' }));
  const ask = s3.lastBatch.findLast((e) => e.type === 'REQ');
  if (ask) await s3.send(JSON.stringify({ v: 1, type: 'RESP', kind: ask.kind, corr: ask.id, ch: 'y' }));
  for (let i = 0; i < 4; i++) await s3.type('s'); // the game says it only some turns after the last push
  const n = s3.events.length;
  await s3.type('k');
  const said = s3.events.slice(n).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
  check('zh-CN: pushing a boulder', said.some((t) => t === '你费了很大力气，推动了巨石。'), said.join(' | '));
  // the rest of what the tutorial says this way
  const says = async (line, keys) => {
    if (line) await s3.send('a ' + JSON.stringify({ a: 'debug', line }));
    const at = s3.events.length;
    for (const k of keys) await s3.type(k);
    return s3.events.slice(at).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
  };
  const is = (name, want, got) => check(`zh-CN: ${name}`, got.includes(want), got.join(' | '));
  is('nothing in hand', '你已经空着手了。', await says('', ['w', '-']));
  await says('tp 61 13', []);
  await says('', ['>']);
  is('up the stairs', '你爬上了楼梯。', await says('', ['<']));
  check('zh-CN: an engraving is read out', zh.some((m) => m.text === '你读到：「用方向键或 h j k l 移动」'), zh.map((m) => m.text).join(' | '));
  await s3.close();
}

console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
