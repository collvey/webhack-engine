#!/usr/bin/env node
/*
 * The map frame's "died" (deaths the hero saw, and whose turn they came on) and
 * "peace" (the peaceful monsters in sight), collvey/webhack-client#219.
 *
 *   test/native/build.sh && node test/native/died.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const s = new Session({ WH_ROLE: 'valkyrie', WH_RACE: 'human', WH_NAME: 'Tester' });
await s.start();
const last = (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data;
const hero = () => { const d = last('INTERACT'); return { x: d.hx, y: d.hy }; };
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
const answer = (kind, extra) => s.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: req().id, ...extra }));
async function dbg(line) {
  let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
  let all = [...evs];
  for (let i = 0; i < 6; i++) {
    const r = req();
    if (!r) break;
    if (r.kind === 'PROMPT_YN') evs = await answer('PROMPT_YN', { ch: 'y' });
    else if (r.kind === 'TEXT' || r.kind === 'MENU' || r.kind === 'PROMPT_MENU') evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    else break;
    all = all.concat(evs);
  }
  return all;
}
async function turns(keys, n = 1) {
  let all = [];
  for (let i = 0; i < n; i++) for (const k of keys) all = all.concat(await s.type(k));
  return all;
}
const frames = (evs) => evs.filter((e) => e.kind === 'MAP_FRAME').map((e) => e.data);
const died = (evs) => frames(evs).flatMap((f) => f.died || []);

// ---- every frame carries both lists
{
  const evs = await turns(['s'], 4);
  const f = frames(evs);
  check('map frames carry "died" and "peace"', f.length > 0 && f.every((d) => Array.isArray(d.died) && Array.isArray(d.peace)), JSON.stringify(Object.keys(f[0] || {})));
}

// ---- nothing dies: nothing reported (only the pet walking about, hurt)
{
  await dbg('mon kill all');
  const p = (await dbg('mon list')).length;
  const evs = await turns(['s'], 15);
  check('no deaths while nothing dies', died(evs).length === 0, JSON.stringify(died(evs)));
}

// ---- the hero's kill: you 1, on the monster's square
{
  await dbg('mon kill all');
  const h = hero();
  await dbg(`terrain ${h.x + 1} ${h.y} floor`);
  await dbg(`mon add newt at ${h.x + 1} ${h.y} hostile asleep`);
  await dbg(`mon set ${h.x + 1} ${h.y} hp 1`);
  let evs = [];
  for (let i = 0; i < 6 && !died(evs).length; i++) evs = evs.concat(await turns(['F', 'l']));
  const d = died(evs);
  check('a monster the hero kills is in "died"', d.length === 1, JSON.stringify(d));
  check('with its square and you 1', d[0]?.x === h.x + 1 && d[0]?.y === h.y && d[0]?.you === 1 && d[0]?.id > 0, JSON.stringify(d[0]));
}

// ---- a pet's kill: you 0
{
  const h = hero();
  await dbg(`mon add little dog at ${h.x + 1} ${h.y} tame`);
  for (const [dx, dy] of [[2, 0], [2, 1], [2, -1]]) { await dbg(`mon add newt at ${h.x + dx} ${h.y + dy} hostile`); await dbg(`mon set ${h.x + dx} ${h.y + dy} hp 1`); }
  let evs = [];
  for (let i = 0; i < 30 && !died(evs).length; i++) evs = evs.concat(await turns(['s']));
  const d = died(evs);
  check('a monster the pet kills in sight is in "died" with you 0', d.length > 0 && d.every((x) => x.you === 0), JSON.stringify(d));
}

// ---- out of sight: not reported
{
  await dbg('mon kill all');
  await dbg('light off');
  const h = hero();
  await dbg(`mon add newt at ${h.x + 4} ${h.y} hostile asleep`);
  const evs = await dbg(`mon kill ${h.x + 4} ${h.y}`);
  check('a death the hero cannot see is not reported', died(evs).length === 0, JSON.stringify(died(evs)));
  await dbg('light on');
}

// ---- peaceful monsters in sight (toward the middle of the map, where the room is)
{
  await dbg('mon kill all');
  const h = hero(), d = h.x > 40 ? -1 : 1;
  for (const k of [1, 2, 3]) await dbg(`terrain ${h.x + k * d} ${h.y} floor`);
  await dbg(`mon add jackal at ${h.x + 3 * d} ${h.y} peaceful asleep`);
  await dbg(`mon add jackal at ${h.x + 2 * d} ${h.y} hostile asleep`);
  await turns(['s'], 3);
  const f = last('MAP_FRAME');      // the newest frame (a turn in which nothing moved sends none)
  const list = (await dbg('mon list')).map((e) => e.data?.text || '').filter((t) => /^</.test(t));
  const at = (re) => list.filter((t) => re.test(t)).map((t) => t.match(/<\s*(\d+),\s*(\d+)>/).slice(1).map(Number));
  const peaceful = at(/ peaceful/), others = at(/^(?!.* peaceful)/);
  const has = ([x, y]) => (f?.peace || []).some(([a, b]) => a === x && b === y);
  check('a peaceful monster in sight is in "peace"', peaceful.length === 1 && has(peaceful[0]), `${JSON.stringify(f?.peace)} / ${JSON.stringify(list)}`);
  check('the pets (and a hostile one, if it was placed) are not', others.length >= 1 && !others.some(has), JSON.stringify(others));
  await dbg('light off');
  await turns(['s'], 3);
  const g = last('MAP_FRAME');
  check('a peaceful monster out of sight is not', Math.max(Math.abs(peaceful[0][0] - h.x), Math.abs(peaceful[0][1] - h.y)) < 2 || !(g?.peace || []).length, JSON.stringify(g?.peace));
}

s.close?.();
const ok = checks.filter(Boolean).length;
console.log(`${ok}/${checks.length} checks passed`);
process.exit(ok === checks.length ? 0 : 1);
