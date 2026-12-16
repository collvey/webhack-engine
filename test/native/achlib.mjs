// Shared helpers for achievements.test.mjs: a debug-mode game driven by lines.
import { Session, Game } from './lib.mjs';

export async function game(env = {}) {
  const s = new Session({ WH_NAME: 'Tester', ...env });
  await s.start();
  const g = {
    s,
    last: (kind) => s.events.filter((e) => e.kind === kind).at(-1)?.data,
    progress: () => g.last('PROGRESS'),
    notes: () => s.events.filter((e) => e.kind === 'NOTE').map((e) => e.data.id),
    msgs: (evs = s.events) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.msgid || e.data.text),
    req: () => s.lastBatch.findLast((e) => e.type === 'REQ'),
    hero: () => new Game(s.events).hero,
    map: () => new Game(s.events),
    /** The whole current level: debug full map, then a redraw (^R), which sends every square shown. */
    async level() {
      await g.dbg('fullmap on');
      const from = s.events.length;
      await s.send('k 18');
      return new Game(s.events.slice(from));
    },
    /** The selectable items of the menu shown last. */
    menuItems() {
      const begin = s.events.findLastIndex((e) => e.kind === 'MENU_BEGIN');
      return s.events.slice(begin).filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable).map((e) => e.data);
    },
    /**
     * Answer whatever the engine asks until it waits for a command again:
     * `yn` a character or (request) => character for questions, `menu`
     * (items, request) => the items to pick for menus (default: none),
     * `text` (request) => a line for getlin.
     */
    async settle(yn = 'y', { menu, text, max = 20 } = {}) {
      let all = [];
      for (let i = 0; i < max; i++) {
        const r = g.req();
        if (!r || s.exited) break;
        const resp = { v: 1, type: 'RESP', kind: r.kind, corr: r.id };
        // in debug mode a death asks "Die?": a string answer never says yes to that
        if (r.kind === 'PROMPT_YN') resp.ch = typeof yn === 'function' ? yn(r) : /^Die\?/.test(r.data.q) ? 'n' : yn;
        else if (/MENU/.test(r.kind)) resp.items = (menu ? menu(g.menuItems(), r) : []).map((it) => ({ item_id: it.item_id, count: -1 }));
        else if (text) resp.text = text(r);
        const evs = await s.send(JSON.stringify(resp));
        all = all.concat(evs);
      }
      return all;
    },
    async dbg(line) {
      const evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
      return evs.concat(await g.settle('y'));
    },
    async keys(text) { return s.send(`t ${text}`); },
    async key(code) { return s.send(`k ${code}`); },
    async answer(extra) { const r = g.req(); return s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ...extra })); },
    /** Cancel whatever the engine is asking, so that the next line is a command. */
    async clear() {
      for (let i = 0; i < 10 && g.req() && !s.exited; i++) {
        const r = g.req();
        const resp = { v: 1, type: 'RESP', kind: r.kind, corr: r.id };
        if (r.kind === 'PROMPT_YN') resp.ch = r.data.choices && r.data.choices.includes('n') ? 'n' : '\u001b';
        else if (/MENU/.test(r.kind)) resp.items = [];
        else resp.text = '\u001b';
        await s.send(JSON.stringify(resp));
      }
    },
    close: () => s.close(),
  };
  return g;
}
