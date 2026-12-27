#!/usr/bin/env node
/*
 * LEVELS and LEVEL_MAP (protocol/level-maps.md): the remembered maps of other
 * levels, without a turn passing and without touching the level the hero is on.
 *
 *   test/native/build.sh && node test/native/level-maps.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(!!ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
let s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '1' });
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
const levels = async () => { await s.send('l {"q":"levels"}'); return last('LEVELS').levels; };
const map = async (l) => { await s.send(`l ${JSON.stringify({ q: 'levelmap', dnum: l.dnum, dlevel: l.dlevel })}`); return last('LEVEL_MAP'); };
/** The terrain and objects on the screen now, without what moves (glyphs below the objects are creatures). */
const terrain = (cells) => new Map(cells.map((c) => (Array.isArray(c) ? [`${c[0]},${c[1]}`, c[2]] : [`${c.x},${c.y}`, c.glyph])));

let ls = await levels();
check('at the start: only the level the hero is on', ls.length === 1 && ls[0].here && ls[0].depth === 1, JSON.stringify(ls));
check('its own map is not served', (await map(ls[0])).ok === false);
check('nor one never visited', (await map({ dnum: 0, dlevel: 5 })).ok === false);
check('nor one that does not exist', (await map({ dnum: 99, dlevel: 1 })).ok === false && (await map({ dnum: 0, dlevel: 99 })).ok === false);

const start = terrain(last('MAP_FRAME').cells), hero1 = last('INTERACT');
await dbg('level 2');
await dbg('mon kill all');
await dbg('map');
const two = terrain(last('MAP_FRAME').cells), feat2 = JSON.stringify(last('INTERACT').feat), stairs2 = JSON.stringify(last('INTERACT').stairs);
ls = await levels();
check('two levels now', ls.length === 2 && ls[1].here && !ls[0].here, JSON.stringify(ls));
const one = await map(ls[0]);
const got = terrain(one.cells);
const strange = [...got].filter(([k]) => !start.has(k));
check('level 1 is what was seen of it, and no more', one.ok && got.size > 10 && strange.length === 0, `${got.size} of ${start.size}`);
check('its staircase is there, though the hero stood on it', one.feat.some(([x, y]) => x === hero1.hx && y === hero1.hy) && one.stairs.some((e) => e.up && e.to === 'The Elemental Planes'), JSON.stringify(one.stairs));

// the level the hero is on is untouched by the reading
const turn = last('STATUS')?.moves ?? last('STATUS')?.turn;
await s.send('l {"x":1,"y":1}');
await act({ a: 'explore', mode: 'walk', fresh: 1 });
const again = terrain(last('MAP_FRAME').cells);
check('the current level is as it was', [...two].filter(([k]) => !again.has(k)).length === 0 && JSON.stringify(last('INTERACT').feat) === feat2 && JSON.stringify(last('INTERACT').stairs) === stairs2);
check('no turn passed for the queries', turn === undefined || (last('STATUS').moves ?? last('STATUS').turn) - turn <= 1);

// a branch: the same depth twice, told apart by dnum
await dbg('level minetn');
ls = await levels();
const mine = ls.find((l) => l.here);
await dbg('level oracle');
ls = await levels();
check('the Mines level is listed with its branch', ls.some((l) => l.dnum === mine.dnum && l.dlevel === mine.dlevel && l.branch === 'The Gnomish Mines'), JSON.stringify(ls));
const m = await map(mine);
check('and its map is served', m.ok && m.cells.length > 0 && m.branch === 'The Gnomish Mines');
const full = await map(ls[1]);
check('a level mapped whole comes back whole', full.ok && [...two].filter(([k]) => !terrain(full.cells).has(k)).length <= 1, `${full.cells?.length} of ${two.size}`);
check('its stairs down are named', full.stairs.some((e) => !e.up && e.to === 'The Dungeons of Doom'), JSON.stringify(full.stairs));
// going back works: the file was only read
await dbg('level 2');
check('the hero can go back there', JSON.stringify(last('INTERACT').feat) === feat2);

// the maps are part of the save
const want = JSON.stringify(await map(mine)), list = JSON.stringify(await levels());
await s.type('S');
await s.type('y');
await s.close();
s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_KEEP_DATA: '1' });
await s.start();
check('after loading the game the same levels are listed', JSON.stringify(await levels()) === list, JSON.stringify(await levels()));
check('and the same map is served', JSON.stringify(await map(mine)) === want && JSON.parse(want).ok);
await s.close();
const failed = checks.filter((c) => !c).length;
console.log(`${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
