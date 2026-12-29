// The quest dialogue in locales/zh-CN/dat/quest.json, one line per clause.
//
// The lines were cut at a fixed width before the names went in (%n, %o ...), so a
// line broke in the middle of a word once they did. This joins the lines of a
// paragraph again and breaks only after punctuation. A line stays under the
// engine's line buffer (BUFSZ, 256 bytes) with room for the names.
//
// Usage: node scripts/i18n/quest-lines.mjs [--check]     (--check: writes nothing, exit 1 if a line would change)
import fs from 'node:fs';

const STORE = 'locales/zh-CN/dat/quest.json';
const WIDTH = 34; // characters, where a clause allows it

export function join(text) {
  // blocks: blank lines and the indentation of a quotation are kept
  const out = [];
  for (const line of text.replace(/\n+$/, '').split('\n')) {
    const last = out.at(-1), indent = /^ */.exec(line)[0].length, body = line.trim();
    if (body && last?.body && last.indent === indent && !/^\*/.test(body)) {
      const gap = /[\w%]$/.test(last.body) && /^[\w%]/.test(body) && !/%\w{1,2}$/.test(last.body) ? ' ' : '';
      last.body += gap + body;
    } else out.push({ indent, body });
  }
  return out;
}

export function lines(text) {
  const out = [];
  for (const { indent, body } of join(text)) {
    let cur = '';
    for (const clause of body.match(/[^，。；：！？…—]*(?:[，。；：！？…—]+[”’）』」]*|$)/g).filter(Boolean)) {
      if (cur && cur.length + clause.length > WIDTH) { out.push(' '.repeat(indent) + cur); cur = clause; } else cur += clause;
    }
    out.push(cur ? ' '.repeat(indent) + cur : '');
  }
  return out.join('\n') + '\n';
}

if (process.argv[1]?.endsWith('quest-lines.mjs')) {
  const tx = JSON.parse(fs.readFileSync(STORE, 'utf8'));
  let changed = 0, bad = 0;
  for (const [k, t] of Object.entries(tx)) for (const f of ['full', 'summary']) {
    if (!t[f]) continue;
    const next = f === 'summary' ? join(t[f]).map((b) => b.body).join('') + '\n' : lines(t[f]);
    if (next !== t[f]) { changed++; t[f] = next; }
    for (const l of next.split('\n')) if (Buffer.byteLength(l) + 24 * (l.match(/%/g)?.length ?? 0) > 250) { bad++; console.log(`${k}: too long for the engine's line buffer: ${l}`); }
  }
  console.log(`${changed} changed, ${bad} too long`);
  if (process.argv.includes('--check')) process.exit(changed || bad ? 1 : 0);
  fs.writeFileSync(STORE, JSON.stringify(tx, null, 2) + '\n');
}
