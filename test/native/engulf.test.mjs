#!/usr/bin/env node
/*
 * INTERACT "engulf" (protocol/engulf.md): which monster the hero is inside of, its health, what it does, and that
 * digestion is about to kill; ESTIMATE about it.
 *
 *   test/native/build.sh && node test/native/engulf.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }
async function inside(mon, seed) {
  const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: String(seed) });
  await s.start();
  const act = async (o) => {
    let ev = await s.send('a ' + JSON.stringify(o)), all = [...ev];
    for (let i = 0; i < 8 && !s.exited; i++) {
      const req = ev.findLast((e) => e.type === 'REQ');
      if (!req) break;
      ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: 'y' }));
      all = all.concat(ev);
    }
    return all;
  };
  const here = () => s.events.findLast((e) => e.kind === 'INTERACT').data;
  await act({ a: 'debug', line: 'mon kill all' });
  await act({ a: 'debug', line: 'char hpmax 900' });
  await act({ a: 'debug', line: 'char hp 900' });
  check(`${mon}: outside, no engulf`, here().engulf === undefined && here().swallowed === false);
  const h = here(), spot = h.adj.find((a) => a.k === 'floor' && (!a.dx || !a.dy)) || h.adj.find((a) => a.k === 'floor');
  await act({ a: 'debug', line: `mon add ${mon} at ${h.hx + spot.dx} ${h.hy + spot.dy} hostile` });
  for (let i = 0; i < 80 && !here().swallowed && !s.exited; i++) await act({ a: 'search' });
  return { s, act, here };
}
for (const [mon, harm] of [['ochre jelly', 'acid'], ['fog cloud', 'fog'], ['dust vortex', 'blind'], ['fire vortex', 'fire'], ['air elemental', 'debris'], ['purple worm', 'digest']]) {
  const { s, act, here } = await inside(mon, 3);
  const d = here(), e = d.engulf;
  check(`${mon}: swallowed, and by whom`, d.swallowed && e?.n === mon && e.harm === harm, JSON.stringify(e));
  if (!e) continue;
  check(`${mon}: its hit points`, e.hp > 0 && e.max >= e.hp);
  const est = (await s.send('l ' + JSON.stringify({ q: 'estimate', kind: 'melee', x: d.hx, y: d.hy }))).findLast((x) => x.kind === 'ESTIMATE').data;
  check(`${mon}: the estimate of a blow: it cannot miss`, est.ok && est.hit === 100 && est.hp === e.hp, JSON.stringify(est));
  if (harm === 'digest') {
    let soon = false, died = false;
    for (let i = 0; i < 60 && !s.exited && here().swallowed && !died; i++) {
      const ev = await act({ a: 'search' }), said = ev.filter((x) => x.kind === 'MESSAGE').map((x) => x.data.text).join(' ');
      if (/thoroughly|utterly/.test(said) && here().swallowed) check('the warning goes with the message', here().engulf?.soon === true, said);
      else if (here().engulf?.soon && !/totally digests/.test(said)) check('no warning without the message', /digests/.test(said) === false, said);
      soon ||= !!here().engulf?.soon; died = /totally digests/.test(said);
    }
    check('digestion was announced before it killed', soon);
  } else {
    const before = here().engulf.hp; await act({ a: 'attack', dx: 1, dy: 0 });
    const now = here().engulf;
    check(`${mon}: a blow lowers them, or it is dead`, !now || now.hp < before || mon === 'fog cloud', `${before} -> ${now?.hp}`);
  }
  s.close?.();
}
console.log(`\n${checks.filter(Boolean).length} of ${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
