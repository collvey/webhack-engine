#!/usr/bin/env node
/* Being digested, in Chinese: it is going on, not over; the last two warnings are whole sentences and say how near the end is.
 *   test/native/build.sh && node test/native/zh-digest.test.mjs */
import { Session } from './lib.mjs';
const s = new Session({ WH_ROLE: 'valkyrie', WH_NAME: 'Tester', WH_LANG: 'zh-CN', WH_SEED: '3' });
await s.start();
const said = [];
const act = async (o) => {
  let ev = await s.send('a ' + JSON.stringify(o)); const all = [...ev];
  for (let i = 0; i < 8 && !s.exited; i++) {
    const req = ev.findLast((e) => e.type === 'REQ'); if (!req) break;
    ev = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: req.kind, corr: req.id, ch: 'y' })); all.push(...ev);
  }
  said.push(...all.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text));
};
const here = () => s.events.findLast((e) => e.kind === 'INTERACT').data;
for (const line of ['mon kill all', 'char hpmax 900', 'char hp 900']) await act({ a: 'debug', line });
const h = here(), f = h.adj.find((a) => a.k === 'floor');
await act({ a: 'debug', line: `mon add purple worm at ${h.hx + f.dx} ${h.hy + f.dy} hostile` });
for (let i = 0; i < 80 && !s.exited && !said.some((t) => /彻底|完全消化|消化殆尽|totally|你死了/.test(t)); i++) await act({ a: 'search' });
const d = said.filter((t) => /消化|digest/.test(t)); console.log(d.join('\n'));
const ok = [d.some((t) => /正在消化你！$/.test(t)), d.some((t) => /正在消化你，快消化完了！$/.test(t)), d.some((t) => /正在消化你，再不出去就要死了！$/.test(t)), !d.some((t) => /[a-z]{3}/i.test(t))];
console.log(ok); process.exit(ok.every(Boolean) ? 0 : 1);
