#!/usr/bin/env node
/*
 * MAP_FRAME "level" (protocol/level-info.md): what level the hero is on.
 *
 *   test/native/build.sh && node test/native/level-info.test.mjs
 */
import { readFileSync } from 'node:fs';
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const spec = JSON.parse(readFileSync(new URL('../../protocol/level-info.json', import.meta.url), 'utf-8'));

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const level = () => s.events.filter((e) => e.kind === 'MAP_FRAME').at(-1)?.data.level;
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'PROMPT_YN', corr: r.id, ch: 'y' }));
    else break;
  }
  return evs;
}
const inSpec = (l) => spec.branches.includes(l.branch) && (l.file === '' || spec.files.includes(l.file)) && l.rooms.every((r) => spec.roomTypes.includes(r.type));

await s.type('s');
{
  const l = level();
  check('the first frame has a level object', !!l, JSON.stringify(l));
  check('version, branch and numbers of the first level', l.v === spec.version && l.branch === 'The Dungeons of Doom' && l.dlevel === 1 && l.depth === 1, JSON.stringify(l));
  check('a random level has no file', l.file === '', l.file);
  check('no role outside the Quest', !('role' in l));
  check('rooms is a list', Array.isArray(l.rooms));
}
{
  await dbg('level oracle');
  let l = level();
  check('the Oracle level names its file', l.file === 'oracle' && l.branch === 'The Dungeons of Doom', JSON.stringify(l));
  check('Delphi is not listed before the hero has seen it', !l.rooms.some((r) => r.type === 'delphi'), JSON.stringify(l.rooms));
  await dbg('fullmap on');
  await s.type('s');
  l = level();
  const d = l.rooms.find((r) => r.type === 'delphi');
  check('Delphi is listed once it is seen, with its rectangle', !!d && d.w > 2 && d.h > 2 && d.x > 0 && d.y > 0, JSON.stringify(l.rooms));
  check('every value is in level-info.json', inSpec(l), JSON.stringify(l));
  await dbg('fullmap off');
}
for (const [name, re, branch] of [['minetn', /^minetn-[1-7]$/, 'The Gnomish Mines'], ['medusa', /^medusa-[1-4]$/, 'The Dungeons of Doom'], ['soko1', /^soko1-[12]$/, 'Sokoban'], ['castle', /^castle$/, 'The Dungeons of Doom'], ['rogue', /^rogue$/, 'The Dungeons of Doom'], ['valley', /^valley$/, 'Gehennom']]) {
  await dbg('level ' + name);
  const l = level();
  check(`level ${name}: file ${l.file}, branch ${l.branch}`, re.test(l.file) && l.branch === branch && inSpec(l), JSON.stringify({ ...l, rooms: l.rooms.length }));
}
{
  await dbg('level Val-goal');
  const l = level();
  check('a Quest level names its file and the role', l.file === 'Val-goal' && l.role === 'val' && l.branch === 'The Quest' && inSpec(l), JSON.stringify(l));
}
{
  await dbg('level wizard1');
  let l = level();
  check('wizard1: no tower before it is seen', l.file === 'wizard1' && !l.rooms.some((r) => r.type === 'wiztower'), JSON.stringify(l));
  await dbg('fullmap on');
  await s.type('s');
  l = level();
  const t = l.rooms.find((r) => r.type === 'wiztower');
  check("wizard1: the Wizard's Tower is a room once seen", !!t && t.w > 5 && t.h > 5 && inSpec(l), JSON.stringify(l.rooms));
  await dbg('fullmap off');
}
await s.close?.();
const failed = checks.filter((c) => !c).length;
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
