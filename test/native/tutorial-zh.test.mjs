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
  const save = await s.type('S');
  await s.close();
  return [...evs, ...save].filter((e) => e.kind === 'MESSAGE').map((e) => e.data);
}
const zh = await firstMessages({ WH_LANG: 'zh-CN' });
check('zh-CN: the first engraving is read in Chinese', zh.some((m) => m.text.includes('用方向键或 h j k l 移动')), zh.map((m) => m.text).join(' | '));
check('zh-CN: the tutorial\'s own message is Chinese', zh.some((m) => m.text === '教程不需要存档。'));
check('zh-CN: msgid keeps the English original for the client to match on', zh.some((m) => m.msgid === 'There is nothing to save in the tutorial.'), JSON.stringify(zh.at(-1)));
const en = await firstMessages({});
check('English is unchanged', en.some((m) => m.text.includes('Move around with the arrow keys or h j k l')) && en.some((m) => m.text === 'There is nothing to save in the tutorial.'));

console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
