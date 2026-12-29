#!/usr/bin/env node
/*
 * A text in a window of its own: its lines are MESSAGE events with "page"
 * (protocol/text-pages.md); what lies here and ordinary messages have none.
 *
 *   test/native/build.sh && node test/native/text-pages.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const said = (n) => s.events.slice(n).filter((e) => e.kind === 'MESSAGE').map((e) => e.data);
async function dbg(line) {
  const n = s.events.length;
  await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6 && req()?.kind === 'PROMPT_YN'; i++) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: req().id, ch: 'y' }));
  return said(n);
}
check('the start of a game is no page', s.events.filter((e) => e.kind === 'MESSAGE').every((e) => !e.data.page));
for (const l of ['char god on', 'mon kill all', 'identify', 'item add potion of booze', 'item add scroll of light', 'identify']) await dbg(l);
let n = s.events.length;
await s.type('\\');
const found = said(n);
check('the discoveries are one page', found.length >= 4 && found.every((m) => m.page === found[0].page && m.page > 0), JSON.stringify(found.map((m) => m.text)));
await dbg('char level 14');
const quest = (await dbg('level Val-strt')).filter((m) => m.page);
check('the story of the quest is a page, with its empty lines', quest.length >= 4 && quest.some((m) => m.gap), JSON.stringify(quest));
await dbg('mon kill all');
for (const l of ['item add 3 rocks', 'item add dagger', 'item add apple']) {
  const letter = /([a-zA-Z]) - /.exec((await dbg(l)).map((m) => m.text).join(' '))[1];
  await s.type('d'); await s.type(letter);
  if (req()) await s.type('y');
}
n = s.events.length;
await s.type(':');
const here = said(n);
check('what lies here is no page', here.length >= 3 && here.every((m) => !m.page), JSON.stringify(here));

const bad = checks.filter((ok) => !ok).length;
console.log(bad ? `${bad} FAILED` : 'all passed');
await s.close();
process.exit(bad ? 1 : 0);
