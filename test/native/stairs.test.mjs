#!/usr/bin/env node
/*
 * INTERACT "stairs" (protocol/stairs.md): which branch each staircase leads
 * to; and auto-explore started on the stairs up never climbs them.
 *
 *   test/native/build.sh && node test/native/stairs.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const MAIN = 'The Dungeons of Doom', MINES = 'The Gnomish Mines', SOKO = 'Sokoban';

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '1' });
await s.start();
const last = (k) => s.events.findLast((e) => e.kind === k)?.data;
const act = async (o) => {
  let ev = await s.send('a ' + JSON.stringify(o));
  for (let i = 0; i < 8 && !s.exited; i++) {
    const req = ev.findLast((e) => e.type === 'REQ');
    if (!req) break;
    ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: o.a === 'debug' ? 'y' : '\u001b' }));
  }
};
const dbg = (line) => act({ a: 'debug', line });
const stairs = () => last('INTERACT').stairs;
const level = () => last('MAP_FRAME').level;
const show = () => JSON.stringify(stairs());
const seeAll = async () => { await dbg('mon kill all'); await dbg('map'); };

check('level 1: nothing unseen is listed', Array.isArray(stairs()) && stairs().every((e) => last('INTERACT').feat.some(([x, y]) => x === e.x && y === e.y)), show());
await seeAll();
check('level 1: the way up leaves the dungeon', stairs().some((e) => e.up && e.to === 'The Elemental Planes') && stairs().some((e) => !e.up && e.to === MAIN), show());

let mines = 0, soko = 0;
for (let k = 2; k <= 9; k++) {
  await dbg('level ' + k);
  await seeAll();
  const all = stairs();
  for (const [name, up] of [[MINES, false], [SOKO, true]]) {
    const to = all.find((e) => e.to === name);
    if (!to) continue;
    if (name === MINES) mines++; else soko++;
    check(`level ${k}: ${name} is a way ${up ? 'up' : 'down'}, and the ordinary one is still there`, to.up === up && all.some((e) => e.up === up && e.to === MAIN), show());
    await dbg(`tp ${to.x} ${to.y}`);
    await act({ a: up ? 'up' : 'down', terrain: true });
    check(`level ${k}: those stairs do lead to ${name}`, level().branch === name, level().branch);
    await seeAll();
    check(`${name}: the way back says ${MAIN}`, stairs().some((e) => e.up !== up && e.to === MAIN), show());
    if (name === MINES) {
      check('the Mines: the way on says the Mines', stairs().some((e) => !e.up && e.to === MINES), show());
      // auto-explore from the stairs up: asked again and again, it never climbs
      const depth = level().depth;
      const first = { x: last('INTERACT').hx, y: last('INTERACT').hy };
      check('the hero stands on the stairs up', stairs().some((e) => e.up && e.x === first.x && e.y === first.y));
      for (let i = 0; i < 12; i++) {
        await act({ a: 'explore', mode: 'walk', fresh: 1 });
        for (let n = 0; last('EXPLORE').on && n < 400; n++) await act({ a: 'explore', mode: 'walk' });
        await dbg(`mon kill all`);
        await dbg('heal');
      }
      check('auto-explore from the stairs up stays on the level or goes further down', level().depth >= depth, `${depth} -> ${level().depth}`);
    }
    await dbg('level ' + k); // by depth: back to the main dungeon only from there
    if (level().branch !== MAIN) { await dbg('level oracle'); await dbg('level ' + k); }
  }
}
check('both branches were met', mines === 1 && soko === 1, `${mines} ${soko}`);
await s.close();
const failed = checks.filter((c) => !c).length;
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
