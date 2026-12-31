#!/usr/bin/env node
/*
 * What the hero knows of a thing in the pack, as fields (protocol/items.md): blessed, uncursed or cursed, the
 * enchantment, burning. "Uncursed" is not in the name of a thing whose enchantment is known.
 *
 *   test/native/build.sh && node test/native/item-facts.test.mjs
 */
import { Session } from './lib.mjs';
const checks = [];
const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_SEED: '1' });
await s.start();
const act = async (o) => {
  let ev = await s.send('a ' + JSON.stringify(o)); const all = [...ev];
  for (let i = 0; i < 8; i++) {
    const r = ev.findLast((e) => e.type === 'REQ'); if (!r) break;
    ev = await s.send(JSON.stringify(r.kind === 'PROMPT_YN' ? { v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' } : { v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
    all.push(...ev);
  }
  return all;
};
const dbg = (line) => act({ a: 'debug', line });
const pack = async () => { const ev = await s.type('i'); const items = ev.filter((e) => e.kind === 'MENU_ITEM').map((e) => e.data); const r = ev.findLast((e) => e.type === 'REQ'); if (r) await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, items: [] })); return items; };
const find = (l, re) => l.find((i) => re.test(i.text));
for (const i of ['uncursed +2 dwarvish iron helm', 'cursed -1 dagger', 'blessed oil lamp', 'scroll of light', 'ring of protection']) await dbg(`item add ${i}`);
let l = await pack();
const sword = find(l, /dagger/);
check('the first dagger: uncursed, though its name does not say so', sword && !/uncursed/.test(sword.text) && sword.buc === 'uncursed' && sword.spe === 0, JSON.stringify(sword));
check('a new thing: nothing known, nothing told', find(l, /scroll/) && find(l, /scroll/).buc === undefined, JSON.stringify(find(l, /scroll/)));
await dbg('identify');
l = await pack();
check('cursed, -1', find(l, /-1 dagger/)?.buc === 'cursed' && find(l, /-1 dagger/)?.spe === -1, JSON.stringify(find(l, /-1 dagger/)));
const lamp = find(l, /lamp/);
check('a lamp that is out', lamp?.buc === 'blessed' && lamp.lit === undefined && lamp.spe === undefined, JSON.stringify(lamp));
await act({ a: 'cmd', key: 97, inv: lamp.accel });
l = await pack();
check('and burning', find(l, /lamp/)?.lit === true, JSON.stringify(find(l, /lamp/)));
for (const i of ['uncursed very rusty corroded long sword', 'uncursed burnt leather armor', 'uncursed poisoned arrow', 'uncursed greased helmet', 'uncursed dagger named rusty']) await dbg(`item add ${i}`);
l = await pack();
for (const i of ['Excalibur', 'Frost Brand', 'Orcrist', 'Grimtooth', 'Vorpal Blade']) await dbg(`item add ${i}`);
l = await pack();
const art = (re) => find(l, re)?.art;
check('Excalibur: d5 to hit, d10 damage, against all', JSON.stringify(art(/Excalibur/)) === '{"hit":5,"dmg":10,"vs":"all"}', JSON.stringify(art(/Excalibur/)));
check('Frost Brand doubles, unless cold is resisted', art(/Frost Brand/)?.dmg === 0 && art(/Frost Brand/)?.vs === 'notCold');
check('Orcrist against orcs', art(/Orcrist/)?.vs === 'orcs');
check('Grimtooth hurts all, finds elves', art(/Grimtooth/)?.vs === 'elves' && art(/Grimtooth/)?.dmgVs === 'all');
check('the Vorpal Blade beheads', art(/Vorpal/)?.fx === 'behead');
const plain = (i) => i && i.ero === undefined && i.poison === undefined && i.grease === undefined;
check('very rusty and corroded: the worse of the two', find(l, /very rusty corroded/)?.ero === 2, JSON.stringify(find(l, /very rusty/)));
check('burnt armor', find(l, /burnt leather/)?.ero === 1);
check('poisoned, greased', find(l, /poisoned/)?.poison === true && find(l, /greased/)?.grease === true);
check('a dagger only called rusty is not', plain(find(l, /named rusty/)), JSON.stringify(find(l, /named rusty/)));
await s.close();
console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
