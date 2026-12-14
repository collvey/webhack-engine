#!/usr/bin/env node
/*
 * collvey/webhack-engine#45: the rules of a tutorial game that the route
 * test does not reach: nobody dies, and a hungry hero is fed once.
 *
 *   test/native/build.sh && node test/native/tutorial-rules.test.mjs
 */
import { Session, Game } from './lib.mjs';
import { startWalk } from './tutorial-walker.mjs';

const OFF = 3;
const CTRL_D = String.fromCharCode(4);
const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

async function game(role = 'valkyrie') {
  const s = new Session({ WH_TUTORIAL: '1', WH_ROLE: role, WH_NAME: 'Tester' });
  const log = [];
  let last = await s.start();
  const note = (evs) => { for (const e of evs) if (e.kind === 'MESSAGE') log.push(e.data.text); return evs; };
  note(last);
  const type = async (text) => { for (const ch of text) last = note(await s.type(ch)); return last; };
  const pos = () => { const i = s.events.filter((e) => e.kind === 'INTERACT').at(-1).data; return { x: i.hx - OFF, y: i.hy - OFF }; };
  const status = () => s.events.filter((e) => e.kind === 'STATUS').at(-1).data;
  const said = (re) => log.some((m) => re.test(m));
  return { s, log, type, pos, status, said, interact: () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data };
}

// --- hunger: one blessed food ration appears underfoot, with the hint ----------
{
  const g = await game();
  for (let i = 0; i < 40 && !g.said(/Looks like you're getting hungry/); i++) await g.type('n20s');
  check('a hungry hero is told how to eat', g.said(/Looks like you're getting hungry/) && g.said(/Comestibles are eaten with 'e'/), `turn ${g.status().turn}`);
  const here = g.interact().here.filter((h) => h.k === 'obj');
  check('a food ration lies underfoot', here.some((h) => /food ration/.test(h.n)), here.map((h) => h.n).join(', '));
  const before = g.log.filter((m) => /Looks like you're getting hungry/.test(m)).length;
  for (let i = 0; i < 10; i++) await g.type('n20s');
  check('the hint is given once', g.log.filter((m) => /Looks like you're getting hungry/.test(m)).length === before && before === 1);
  // --- starving does not end the game ------------------------------------------
  for (let i = 0; i < 200 && !g.said(/That would have killed you/); i++) await g.type('n20s');
  check('starvation does not kill: the hero gets back up', g.said(/That would have killed you\.  In the tutorial you get back up\./), `turn ${g.status().turn}`);
  check('and the game goes on, with full hit points', g.status().hp === g.status().hpmax && !g.s.exited, `hp ${g.status().hp}/${g.status().hpmax}`);
  check('no tombstone, no score list', !g.said(/REST IN PEACE|Do you want your possessions identified|You starve to death/i) || !g.s.events.some((e) => e.kind === 'EXIT'));
  // --- #quit leaves the tutorial the way a portal does ---------------------------
  await g.type('#');
  let last = await g.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: 'GETLIN', corr: g.s.lastBatch.findLast((e) => e.type === 'REQ')?.id, text: 'quit' }));
  for (let i = 0; i < 3 && !g.s.exited && g.s.lastBatch.some((e) => e.type === 'REQ'); i++) await g.type('y');
  const code = await g.s.close();
  check('#quit ends the tutorial with NOTE tutorial-exit and status 0', code === 0 && g.s.events.some((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-exit'), `status ${code}`);
}

// --- lava: back to the way into the lesson, not a random square (collvey/webhack-engine#60) ---
{
  const w = await startWalk('valkyrie');
  await w.go(6, 15);
  const hp0 = w.status().hp;
  let back = 0;
  for (let i = 0; i < 20; i++) {
    await w.go(6, 15);
    await w.type('l'); // the lava of station 5 is at (7,15)
    if (w.pos().x === 5 && w.pos().y === 11) back++;
  }
  check('station 5: walking into the lava 20 times puts the hero just inside the door (5,11) every time', back === 20, `${back}/20`);
  check('the hero is told what happened', w.log.some((m) => /You fall into the lava!/.test(m)) && w.log.some((m) => /you are back at the start of this lesson/.test(m)));
  check('nothing burns and nobody "would have died"', w.status().hp === hp0 && !w.log.some((m) => /into flame|would have killed|solid land/i.test(m)), `hp ${w.status().hp}/${hp0}`);
  await w.s.close();
}

console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
