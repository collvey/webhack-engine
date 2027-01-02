#!/usr/bin/env node
/*
 * The Parting Gift of the Gods (protocol/gift.md): a first-time game begins with a chest in its first room, and the gold
 * and the whistle are in it, not in the pack; a classic game has none.
 *
 *   test/native/build.sh && node test/native/gift.test.mjs
 */
import { Session } from './lib.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`); };
const packOf = (s) => JSON.stringify(s.events.filter((e) => /INVENTORY|MENU_ITEM/.test(e.kind)));

for (const [role, seed, lang] of [['samurai', 3, ''], ['wizard', 4, 'zh-CN'], ['tourist', 5, ''], ['knight', 6, ''], ['archeologist', 8, '']]) {
  const s = new Session({ WH_ROLE: role, WH_NAME: 'Tester', WH_SEED: String(seed), WH_GAME_MODE: 'first-time', NETHACKOPTIONS: '!color', ...(lang ? { WH_LANG: lang } : {}) });
  await s.start(); await s.type('s');
  const name = lang ? '诸神的饯行礼' : 'Parting Gift of the Gods', said = s.events.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' | ');
  check(`${role}: the chest is spoken of`, said.includes(name), said);
  const d = s.events.findLast((e) => e.kind === 'INTERACT').data;
  check(`${role}: where it stands`, Array.isArray(d.gift) && Math.max(Math.abs(d.gift[0] - d.hx), Math.abs(d.gift[1] - d.hy)) <= 8 && (d.gift[0] !== d.hx || d.gift[1] !== d.hy), JSON.stringify([d.gift, d.hx, d.hy]));
  const act = async (a) => { let evs = await s.send('a ' + JSON.stringify(a)), all = [...evs]; for (let i = 0; i < 12 && !s.exited; i++) { const r = s.lastBatch.findLast((e) => e.type === 'REQ'); if (!r) break; const items = s.lastBatch.filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable); evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ...(r.kind === 'PROMPT_YN' ? { ch: /y/.test(r.data.choices) ? 'y' : r.data.def } : { items: (/do what|做什么/i.test(JSON.stringify(s.lastBatch)) ? items.slice(1, 2) : items).map((e) => ({ item_id: e.data.item_id, count: -1 })) }) })); all.push(...evs); } return all; };
  const gold = (await act({ a: 'debug', line: 'item list' })).filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text).join(' | ');
  check(`${role}: no whistle and no 5000 gold in the pack`, !/whistle|哨/.test(packOf(s) + gold) && !/5[0-9]{3} (gold|枚金币)/.test(packOf(s) + gold), gold.slice(0, 400));
  await s.close();
}
{
  const s = new Session({ WH_ROLE: 'samurai', WH_NAME: 'Tester', WH_SEED: '3', WH_GAME_MODE: 'classic', NETHACKOPTIONS: '!color' });
  await s.start(); await s.type('s');
  check('a classic game has no chest', !s.events.some((e) => e.kind === 'MESSAGE' && /Parting Gift/.test(e.data.text)));
  await s.close();
}
console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
