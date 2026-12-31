#!/usr/bin/env node
/*
 * A monster held in a trap beside the hero (protocol/held.md): INTERACT says
 * which trap holds it ("held") and offers #untrap, and the action helps it out.
 *
 *   test/native/build.sh && node test/native/untrap-monster.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
let s;
const interact = () => s.events.filter((e) => e.kind === 'INTERACT').at(-1).data;
const textOf = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' | ');
const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
async function act(a, ch = '\x1b') {
  let evs = await s.send('a ' + JSON.stringify(a));
  let all = [...evs];
  for (let i = 0; i < 6 && req(); i++) {
    if (req().kind === 'PROMPT_YN') evs = await s.type(ch);
    else evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req().kind, corr: req().id, selected: [] }));
    all = all.concat(evs);
  }
  return textOf(all);
}
const dbg = (line) => act({ a: 'debug', line }, 'y');

/**
 * The hero at one end of a passage, a monster at the other, the trap between
 * them: the monster can only come through the trap. A monster may know the
 * trap and wait, so this is tried with new ones. Returns the neighbour.
 */
async function hold(trap, monster, how = 'hostile', role = 'valkyrie') {
  for (let game = 0; game < 12; game++) {
    s = new Session({ WH_ROLE: role, WH_NAME: 'Tester', NETHACKOPTIONS: '!color,pettype:none', WH_SEED: String(game + 1) });
    await s.start();
    await s.type('s');
    const { hx, hy } = interact();
    const dir = [1, -1].find((d) => [1, 2].every((n) => hx + d * n > 2 && hx + d * n < 77));
    await dbg('set hpmax 500'); await dbg('set hp 500');
    for (let x = hx - 1; x <= hx + 1; x++) for (let y = hy - 1; y <= hy + 1; y++) if (y !== hy || x === hx - dir) await dbg(`terrain ${x} ${y} stone`);
    for (const n of [2, 3]) for (const y of [hy - 1, hy + 1]) await dbg(`terrain ${hx + dir * n} ${y} stone`);
    await dbg(`terrain ${hx + dir * 3} ${hy} stone`);
    await dbg(`terrain ${hx + dir} ${hy} floor`); await dbg(`terrain ${hx + dir * 2} ${hy} floor`);
    await dbg(`trap ${hx + dir} ${hy} ${trap}`);
    await dbg(`mon add ${monster} ${how} at ${hx + dir * 2} ${hy}`);
    for (let i = 0; i < 12; i++) {
      const a = interact().adj.find((e) => e.dx === dir && e.dy === 0);
      if (a?.held) return a;
      await s.type('s');
    }
    if (game < 11) await s.close();
  }
  return null;
}

for (const [trap, kind, monster, did] of [
  ['bear trap', 5, 'ogre', /You remove the bear trap from/],
  ['web', 18, 'hill orc', /You remove the webbing from/],
  ['pit', 11, 'gnome', /You pull .* out of the pit/],
]) {
  const a = await hold(trap, monster);
  check(`${trap}: the ${monster} in it is "held", #untrap offered`, a?.k === 'hostile' && a.held.t === kind && a.held.n === trap && a.acts.includes('untrap') && a.acts.includes('attack') && !a.held.stone, JSON.stringify(a));
  if (!a) continue;
  let said = '', free = false;
  for (let i = 0; i < 60 && !free; i++) {
    const now = interact().adj.find((e) => e.dx === a.dx && e.dy === 0);
    if (!now?.held) break;
    said = await act({ a: 'untrap', dx: a.dx, dy: 0 });
    free = did.test(said);
  }
  check(`${trap}: the action takes it out of the trap`, free, said);
  const after = interact().adj.find((e) => e.dx === a.dx && e.dy === 0);
  check(`${trap}: afterwards it is no longer "held"`, !after?.held, JSON.stringify(after));
  await s.close();
}

// bare hands and a cockatrice in a pit
{
  const a = await hold('pit', 'chickatrice');
  check('a chickatrice in a pit, bare hands: "stone" warns', a?.held?.stone === true, JSON.stringify(a));
  if (a) await s.close();
  const b = await hold('web', 'chickatrice');
  check('in a web only the web is touched: no "stone"', !!b?.held && !b.held.stone, JSON.stringify(b));
  if (b) await s.close();
  const c = await hold('pit', 'chickatrice', 'hostile', 'samurai');
  if (c) {
    await dbg('item equip leather gloves');
    await s.type('s');
    const d = interact().adj.find((e) => e.dx === c.dx && e.dy === 0);
    check('with gloves on: no "stone"', !!d?.held && !d.held.stone, JSON.stringify(d));
    await s.close();
  } else check('with gloves on: a chickatrice in a pit', false);
}

// a monster that is not in a trap
{
  s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', NETHACKOPTIONS: '!color,pettype:none', WH_SEED: '1' });
  await s.start();
  await s.type('s');
  const h = interact(), sq = h.adj.find((a) => a.k === 'floor');
  await dbg(`mon add newt asleep at ${h.hx + sq.dx} ${h.hy + sq.dy}`);
  const a = interact().adj.find((e) => e.dx === sq.dx && e.dy === sq.dy);
  check('a free monster: no "held", no #untrap', a?.n === 'newt' && !a.held && !a.acts.includes('untrap'), JSON.stringify(a));
  await s.close();
}

console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
