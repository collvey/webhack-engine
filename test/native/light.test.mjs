#!/usr/bin/env node
/*
 * collvey/webhack-engine#72: what the map frame says about light, for the
 * client's lighting (collvey/webhack-client#129).
 *
 *   test/native/build.sh && node test/native/light.test.mjs
 *
 * MAP_FRAME.light = { seen: [21 rows of 80 bits in hex], lit: [the same],
 * src: [{x, y, r, k, o|m}] }. The fights' test hook (whestimate.c) is used to
 * hand the hero a lit lamp and to put a monster that sheds light in view.
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const bit = (rows, x, y) => (parseInt(rows[y][x >> 2], 16) >> (3 - (x & 3))) & 1;
const count = (rows) => rows.reduce((n, r) => n + [...r].reduce((m, c) => m + [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4][parseInt(c, 16)], 0), 0);

const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester' });
await s.start();
const frame = () => s.events.filter((e) => e.kind === 'MAP_FRAME').at(-1).data;
const hero = () => { const d = s.events.filter((e) => e.kind === 'INTERACT').at(-1).data; return { x: d.hx, y: d.hy }; };
const setup = (q) => s.send('l ' + JSON.stringify({ q: 'estimate', setup: 1, ...q }));
const turn = () => s.type('s');

await turn();
{
  const f = frame(), h = hero(), L = f.light;
  check('the map frame has light: seen, lit, src', !!L && Array.isArray(L.seen) && Array.isArray(L.lit) && Array.isArray(L.src), L ? Object.keys(L).join(' ') : 'no light field');
  check('21 rows of 80 bits each', L.seen.length === 21 && L.lit.length === 21 && L.seen.every((r) => r.length === 20) && L.lit.every((r) => r.length === 20));
  check("the hero's own square is in sight", bit(L.seen, h.x, h.y) === 1);
  check('more than the one square is in sight at the start', count(L.seen) > 1, `${count(L.seen)} squares`);
  // nothing beyond the map: a square that shows nothing and is not in sight is neither seen nor lit
  const stone = new Set(f.cells.filter((c) => c.ch === ' ').map((c) => `${c.x},${c.y}`));
  let leaks = 0;
  for (let y = 0; y < 21; y++) for (let x = 0; x < 80; x++) if (stone.has(`${x},${y}`) && !bit(L.seen, x, y) && bit(L.lit, x, y)) leaks++;
  check('no square that the map shows blank and that is out of sight is marked lit', leaks === 0, `${leaks} such squares`);
  check('no light source at the start (a Valkyrie carries none)', L.src.length === 0, JSON.stringify(L.src));
}

// a lit lamp in the pack: one source on the hero's square
await setup({ dx: 1, dy: 0, carry: 'lit oil lamp' });
await turn();
{
  const L = frame().light, h = hero();
  const mine = L.src.filter((x) => x.k === 'hero');
  check('a lit oil lamp in the pack is a light source on the hero', mine.length === 1 && mine[0].x === h.x && mine[0].y === h.y, JSON.stringify(L.src));
  check('its range is the engine\'s (an oil lamp: 3) and its object type is given', mine[0]?.r === 3 && typeof mine[0]?.o === 'number', JSON.stringify(mine[0]));
  check('the squares around the hero are lit', [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => h.x + dx > 0 && h.x + dx < 80 && h.y + dy >= 0 && h.y + dy < 21).some(([dx, dy]) => bit(L.lit, h.x + dx, h.y + dy) === 1));
}

// a monster that sheds light, in view: listed; gone: not listed
{
  const h = hero();
  const dx = h.x + 3 > 77 ? -3 : 3;
  await setup({ dx, dy: 0, mon: 'yellow light', frozen: 1 });
  await turn();
  let L = frame().light;
  const mon = L.src.filter((x) => x.k === 'mon');
  check('a yellow light in view is a light source of kind mon, on its square', mon.length === 1 && mon[0].x === h.x + dx && mon[0].y === h.y, JSON.stringify(L.src));
  check('with the range the engine gives it (1 for a yellow light) and its monster type', mon[0]?.r === 1 && typeof mon[0]?.m === 'number', JSON.stringify(mon[0]));
  await setup({ dx, dy: 0, mon: 'newt', frozen: 1 }); // the square is cleared first: the yellow light is gone
  await turn();
  L = frame().light;
  check('when it is gone it is no longer listed; the lamp still is', L.src.filter((x) => x.k === 'mon').length === 0 && L.src.filter((x) => x.k === 'hero').length === 1, JSON.stringify(L.src));
}
await s.close();
console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
