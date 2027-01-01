#!/usr/bin/env node
/*
 * MAP_FRAME.built.under after a trap is gone: the map draws a trap that things lie on from it. Disarming such a trap
 * changes no picture on the map (the same thing is still on top), so no new frame was sent and the trap stayed drawn.
 *
 *   test/native/build.sh && node test/native/trap-gone.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`); };
const TRAPS = (g) => g >= 2359 + 42 && g <= 2359 + 64;

// [the trap, what lies on it]
for (const [trap, ...things] of [['dart trap', '15 darts'], ['arrow trap', '15 arrows'], ['bear trap', 'beartrap'], ['land mine', 'land mine'], ['web', 'dagger'], ['dart trap', 'dagger'], ['bear trap', 'newt corpse'], ['arrow trap']]) {
  const s = new Session({ WH_ROLE: 'rogue', WH_NAME: 'Tester', WH_SEED: '5', NETHACKOPTIONS: '!color,pettype:none' });
  await s.start();
  const act = async (a) => {
    let evs = await s.send('a ' + JSON.stringify(a)), said = '';
    for (let i = 0; i < 6; i++) {
      said += evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' ');
      const r = s.lastBatch.findLast((e) => e.type === 'REQ');
      if (r?.kind !== 'PROMPT_YN') break;
      evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' }));
    }
    return said;
  };
  const dbg = (line) => act({ a: 'debug', line });
  await s.type('s');
  const last = (k) => s.events.findLast((e) => e.kind === k).data;
  await dbg('mon kill all'); await dbg('char god on'); await dbg('char level 30');
  const d = last('INTERACT');
  const { dx, dy } = d.adj.find((a) => a.k === 'floor');
  const x = d.hx + dx, y = d.hy + dy, name = `${trap}${things.length ? ' under a ' + things : ''}`;
  for (const t of things) {
    await dbg(`tp ${x} ${y}`);
    const inv = /(?:^|\s)([a-zA-Z]) - /.exec(await dbg(`item add uncursed ${t}`))?.[1];
    check(`${name}: have it`, inv);
    await act({ a: 'drop', inv });
    await dbg(`tp ${d.hx} ${d.hy}`);
  }
  await dbg(`trap ${x} ${y} ${trap}`);
  await s.type('s');
  const drawn = () => { const f = last('MAP_FRAME'); return [f.cells.find((c) => c.x === x && c.y === y)?.glyph, f.built.under.find((u) => u[0] === x && u[1] === y)?.[2]]; };
  check(`${name}: drawn`, TRAPS(drawn()[things.length ? 1 : 0]), JSON.stringify(drawn()));
  let said = '';
  for (let i = 0; i < 60 && !/You (disarm|succeed)/.test(said); i++) {
    const h = last('INTERACT');
    if (h.hx !== x - dx || h.hy !== y - dy) await dbg(`tp ${x - dx} ${y - dy}`);   // a failed try walked onto it
    await dbg(`trap ${x} ${y} ${trap}`);   // and set it off
    await s.type('s');
    said = await act({ a: 'untrap', dx, dy });
  }
  check(`${name}: disarmed`, /You (disarm|succeed)/.test(said), said);
  check(`${name}: no longer drawn, at once`, !drawn().some((g) => g && TRAPS(g)), JSON.stringify(drawn()));
  await s.close();
}
console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
