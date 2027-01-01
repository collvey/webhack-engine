#!/usr/bin/env node
/*
 * What INTERACT says of a sacrifice and a prayer (protocol/altar.md), against what then happens.
 *
 *   test/native/build.sh && node test/native/altar.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`); };

async function game(role, race, align, lang, seed = '7') {
  const s = new Session({ WH_ROLE: role, WH_RACE: race, WH_ALIGN: align, WH_NAME: 'Tester', WH_SEED: seed, NETHACKOPTIONS: '!color,pettype:none', ...(lang ? { WH_LANG: lang } : {}) });
  await s.start();
  const act = async (a, raw) => {
    let evs = raw ? await s.type(raw) : await s.send('a ' + JSON.stringify(a)), said = '';
    for (let i = 0; i < 12 && !s.exited; i++) {
      said += ' ' + evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' ');
      const r = s.lastBatch.findLast((e) => e.type === 'REQ');
      if (!r) break;
      evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ...(r.kind === 'PROMPT_YN' ? { ch: /Force the gods|Die\?/.test(r.data.q) ? 'n' : 'y' } : { selected: [] }) }));
    }
    return said;
  };
  const dbg = (line) => act({ a: 'debug', line });
  const last = () => s.events.findLast((e) => e.kind === 'INTERACT').data;
  await s.type('s');
  await dbg('mon kill all');
  // off the stairs
  const d0 = last(), a0 = d0.adj.find((e) => e.k === 'floor');
  await dbg(`tp ${d0.hx + a0.dx} ${d0.hy + a0.dy}`); await s.type('s');
  const g = {
    s, act, dbg, last,
    altar: async (al) => { const d = last(); await dbg(`terrain ${d.hx} ${d.hy} altar${al ? ':' + al : ''}`); await s.type('s'); return last().here.find((e) => e.t === 'altar'); },
    corpse: async (what) => { const inv = /(?:^|\s)([a-zA-Z]) - /.exec(await dbg(`item add ${what} corpse`))?.[1]; if (inv) await act({ a: 'drop', inv }); /* else too heavy: it fell */ const c = last().here.find((e) => e.k === 'obj' && e.corpse); return c; },
    offer: (c) => act({ a: 'offer', ids: [c.id] }),
  };
  return g;
}
const WENT = { own: /hopeful feeling|reconciliation|four-leaf|brushes|glimpse|absolved|mollified/, claim: /sense a conflict/, convert: /accepts your allegiance/, reject: /rejects your sacrifice/, anger: /regret this infamous|repay loyalty|insult/, none: /Nothing happens|seems? to happen/i, stain: /altar is stained/, demon: /blood covers the altar/, wrath: /dare desecrate/ };

// [role, race, the hero's, the altar, the corpse, alignment record, what is to be said]
for (const [role, race, mine, altar, what, rec, r, why] of [
  ['wizard', 'orc', 'chaotic', 'chaotic', 'newt', 10, 'own'],
  ['wizard', 'orc', 'chaotic', 'lawful', 'newt', 10, 'claim'],
  ['wizard', 'orc', 'chaotic', '', 'newt', 10, 'claim'],
  ['wizard', 'orc', 'chaotic', 'lawful', 'newt', -5, 'convert'],
  ['wizard', 'orc', 'chaotic', '', 'newt', -5, 'reject'],
  ['samurai', 'human', 'lawful', 'lawful', 'human', 10, 'anger', 'race'],
  ['samurai', 'human', 'lawful', 'lawful', 'white unicorn', 10, 'anger', 'insult'],
  ['samurai', 'human', 'lawful', 'lawful', 'black unicorn', 10, 'own', 'rival'],
  ['samurai', 'human', 'lawful', 'neutral', 'white unicorn', 10, 'convert', 'kin'],
  ['wizard', 'human', 'chaotic', 'lawful', 'human', 10, 'stain', 'race'],
  ['wizard', 'human', 'chaotic', 'chaotic', 'human', 10, 'demon', 'race'],
]) {
  const g = await game(role, race, mine);
  const t = await g.altar(altar);
  await g.dbg(`char align ${rec}`); await g.dbg('char god on'); await g.s.type('s');
  const here = g.last().here.find((e) => e.t === 'altar').altar, c = await g.corpse(what);
  const name = `${mine} ${race}, ${altar || "Moloch's"} altar, ${what}, record ${rec}`;
  check(`${name}: ${r} ${why ?? ''}`, c?.offer?.r === r && c.offer.why === why, JSON.stringify([here, c?.offer]));
  if (!why) check(`${name}: the altar says so too`, here.r === r, JSON.stringify(here));
  const said = await g.offer(c);
  check(`${name}: and so it goes`, WENT[r].test(said), said);
  if (r === 'claim') check(`${name}: the names are right`, said.includes(`between ${here.own} and ${here.god}`), said + JSON.stringify(here));
  await g.s.close();
}
{ // how often
  const g = await game('wizard', 'orc', 'chaotic');
  let won = 0, n = 0, odds = 0;
  await g.dbg('char god on');
  for (; n < 120; n++) {
    await g.dbg('mon kill all'); const t = await g.altar('lawful'); odds = t.altar.odds;
    await g.dbg('char align 10'); await g.dbg('char luck 0');
    const c = await g.corpse('newt');
    if (/power of .* increase/.test(await g.offer(c))) won++;
  }
  check(`turning an altar at level 1: ${odds}%, ${won} of ${n}`, odds === 33 && Math.abs(won / n - 0.333) < 0.14);
  await g.s.close();
}
{ // an old corpse
  const g = await game('wizard', 'orc', 'chaotic');
  await g.dbg('char god on'); await g.altar('chaotic');
  const fresh = await g.corpse('newt');
  for (let i = 0; i < 60; i++) { await g.s.type('s'); if (i % 10 === 9) await g.dbg('mon kill all'); }
  const c = g.last().here.find((e) => e.k === 'obj' && e.corpse);
  check('a corpse of 60 turns: nothing', fresh.offer.r === 'own' && c?.offer?.r === 'none' && c.offer.why === 'old', JSON.stringify([fresh.offer, c?.offer]));
  const said = await g.offer(c);
  check('and nothing happens', WENT.none.test(said), said);
  await g.s.close();
}
{ // prayers
  const g = await game('wizard', 'orc', 'chaotic');
  const self = () => g.last().self;
  await g.dbg('char god on'); await g.dbg('char align 10'); await g.s.type('s');
  check('a prayer goes to the own god', self().god === self().own && !self().praykind, JSON.stringify(self()));
  const t = await g.altar('lawful');
  check("on another's altar to that one", self().god === t.altar.god && self().god !== self().own && self().praykind === 'other' && self().odds === 0, JSON.stringify(self()));
  await g.dbg('char prayer 0'); await g.dbg('char luck 0');
  let said = await g.act({ a: 'pray' });
  check('so it is said, and it does not help', said.includes(`praying to ${self().god}`), said);
  await g.dbg('level valley'); await g.dbg('mon kill all'); await g.s.type('s');
  const own = self().own;
  check('in Gehennom still to the own god', self().god === own && self().praykind === 'hell', JSON.stringify(self()));
  await g.dbg('char align 0'); await g.dbg('char prayer 0');
  said = await g.act({ a: 'pray' });
  check('who cannot help; Moloch answers', said.includes(`praying to ${own}`) && said.includes(`${own} can't help you`) && /Moloch/.test(said), said);
  const m = await g.altar('');
  check("Moloch's altar in Gehennom: a prayer to him, a sacrifice refused", self().god === 'Moloch' && self().praykind === 'hell' && m.altar.r === 'reject' && m.altar.moloch, JSON.stringify([self(), m.altar]));
  await g.dbg('char align 10');
  const c = await g.corpse('newt');
  said = await g.offer(c);
  check('so it is', WENT.reject.test(said) && /Moloch rejects/.test(said), said);
  await g.s.close();
}
// the high altars: Moloch's, and the three of the Astral Plane, of which one is the hero's
for (const level of ['sanctum', 'astral']) {
  const seen = [];
  for (let k = 0; k < (level === 'astral' ? 3 : 1); k++) {
    const g = await game('wizard', 'orc', 'chaotic');
    await g.dbg('char god on'); await g.dbg('char level 30'); await g.dbg('char align 10');
    const inv = /(?:^|\s)([a-zA-Z]) - /.exec(await g.dbg('item add newt corpse'))?.[1]; await g.dbg(`level ${level}`); await g.dbg('fullmap on'); await g.s.type('s');
    const f = g.s.events.findLast((e) => e.kind === 'MAP_FRAME').data;
    const at = [...f.cells.filter((c) => c.glyph === 2386).map((c) => [c.x, c.y]), ...f.built.under.filter((u) => u[2] === 2386)].sort((a, b) => a[0] - b[0] || a[1] - b[1])[k];
    check(`${level}: altar ${k + 1}`, at);
    if (!at) { await g.s.close(); continue; }
    await g.dbg('mon kill all'); await g.dbg(`tp ${at[0]} ${at[1]}`); await g.dbg('mon kill all'); await g.s.type('s');
    const t = g.last().here.find((e) => e.t === 'altar')?.altar;
    seen.push(t?.r);
    check(`${level}: a high altar, ${t?.god}: ${t?.r}`, t?.high && t.r === (t.god === t.own ? 'own' : 'wrath') && !!t.moloch === (level === 'sanctum'), JSON.stringify(t));
    const said = await g.act({ a: 'offer', inv });
    check(`${level}: so it is`, WENT[t.r].test(said), said);
    await g.s.close();
  }
  if (level === 'astral') check('astral: one of the three is the own god\'s', seen.filter((r) => r === 'own').length === 1, seen.join());
}
{ // LOOKAT, and the Chinese name
  const g = await game('wizard', 'orc', 'chaotic', 'zh-CN');
  const d = g.last(), a = d.adj.find((e) => e.k === 'floor');
  await g.dbg(`terrain ${d.hx + a.dx} ${d.hy + a.dy} altar:lawful`); await g.s.type('s');
  await g.s.send('l ' + JSON.stringify({ x: d.hx + a.dx, y: d.hy + a.dy }));
  const look = g.s.events.findLast((e) => e.kind === 'LOOKAT')?.data;
  check('looked at from beside', look?.altar?.r === 'claim', JSON.stringify(look));
  const t = await g.altar('lawful');
  check('its name in Chinese', t.n === `${t.altar.god}的祭坛（守序）`, t.n);
  await g.s.close();
}
console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
