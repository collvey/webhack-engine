#!/usr/bin/env node
/*
 * WebHack i18n — the zh-CN messages as whole sentences.
 *
 * A message is a format string plus words, and the catalog translates each by
 * itself: "With %s effort you move %s." and "great" were both right and the
 * sentence was not. This reads the calls in src/*.c that print or build a
 * message, puts the words that the code itself passes into the translated
 * format string, and prints the sentences for a person to read.
 *
 *   node scripts/i18n/read-sentences.mjs uhitm.c shk.c      sentences of these files (all: no name)
 *   node scripts/i18n/read-sentences.mjs --plain eat.c      the messages without a placeholder too
 *   node scripts/i18n/read-sentences.mjs --changed HEAD     the sentences that read otherwise than at
 *                                                           that commit: after an edit of the catalog
 *   node scripts/i18n/read-sentences.mjs --check            exit 1 when a sentence has a known fault
 *
 * A name that is only known in play is shown by an example (豺狼, 长剑), any
 * other expression as ‹expression›.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i < 0) return false; args.splice(i, 1); return true; };
const plain = flag('--plain'), check = flag('--check');
const ci = args.indexOf('--changed');
const changed = ci >= 0 ? args.splice(ci, 2)[1] || 'HEAD' : null;

const ESC = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', "'": "'", '?': '?' };
const decode = (lit) => Buffer.from(lit.replace(/\\([0-7]{1,3})|\\(.)/g, (m, o, c) => (o ? String.fromCharCode(parseInt(o, 8)) : (ESC[c] ?? c))), 'latin1').toString('utf8');
function readCatalog(text) {
  const out = new Map();
  for (const m of text.matchAll(/^    \{ "((?:[^"\\]|\\.)*)", "((?:[^"\\]|\\.)*)" \},$/gm)) { const k = decode(m[1]); if (!out.has(k)) out.set(k, decode(m[2])); }
  return out;
}
export let catalog = readCatalog(fs.readFileSync(path.join(root, 'src/nhi18n_catalog.h'), 'latin1'));

// ---- C, as far as calls and their arguments go --------------------------------
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => (m.startsWith('/*') ? m.replace(/[^\n]/g, ' ') : m))
  .replace(/^[ \t]*#.*$/gm, (m) => ' '.repeat(m.length));
/** Index just past the bracket that closes the one at i. */
function close(s, i) {
  let d = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { for (i++; s[i] !== c && i < s.length; i++) if (s[i] === '\\') i++; }
    else if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') { if (!--d) return i + 1; }
  }
  return s.length;
}
/** Split at a top-level character. */
function split(s, ch) {
  const out = []; let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { for (i++; s[i] !== c && i < s.length; i++) if (s[i] === '\\') i++; }
    else if (c === '(' || c === '[') i = close(s, i) - 1;
    else if (c === ch) { out.push(s.slice(from, i)); from = i + 1; }
  }
  out.push(s.slice(from));
  return out.map((x) => x.trim());
}
const literal = (s) => (/^("(?:[^"\\]|\\.)*"\s*)+$/.test(s) ? [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => decode(m[1])).join('') : null);
/** cond ? a : b -> [a, b] */
function branches(s) {
  const q = split(s, '?');
  if (q.length < 2) return null;
  const rest = s.slice(s.indexOf(q[0]) + q[0].length).replace(/^\s*\?/, '');
  // the ':' of this '?'
  let d = 0;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (c === '"' || c === "'") { for (i++; rest[i] !== c && i < rest.length; i++) if (rest[i] === '\\') i++; }
    else if (c === '(' || c === '[') i = close(rest, i) - 1;
    else if (c === '?') d++;
    else if (c === ':') { if (!d--) return [rest.slice(0, i).trim(), rest.slice(i + 1).trim()]; }
  }
  return null;
}

// ---- what an argument may be --------------------------------------------------
const MON = '豺狼', OBJ = '长剑';
const tr = (id, ctx) => (ctx && catalog.get(`${ctx}\u0004${id}`)) ?? catalog.get(id) ?? (/[A-Za-z]/.test(id) ? `[EN:${id}]` : id);
const PART = { ARM: '手臂', EYE: '眼睛', FACE: '脸', FINGER: '手指', FINGERTIP: '指尖', FOOT: '脚', HAND: '手', HANDED: '用手', HEAD: '头', LEG: '腿', LIGHT_HEADED: '头晕', NECK: '脖子', SPINE: '脊柱', TOE: '脚趾', HAIR: '头发', BLOOD: '血', LUNG: '肺', NOSE: '鼻子', STOMACH: '胃' };
const uniq = (a) => [...new Set(a)];
/** The file that is being read, for its tables of words. */
let whole = '';
function table(name, ctx) {
  const m = new RegExp(`\\b${name}\\s*(\\[[^\\]]*\\]\\s*)+=\\s*\\{`).exec(whole);
  if (!m) return null;
  const o = m.index + m[0].length - 1, words = [...whole.slice(o, close(whole, o)).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => decode(x[1])).filter(Boolean);
  return words.length ? uniq(words.map((w) => tr(w, ctx))).slice(0, 8) : null;
}
/** The function that is being read: a plain variable is looked up in its assignments. */
let body = '', open_ = new Set(), known = new Map();
function assigned(name) {
  if (open_.has(name) || open_.size > 2) return null;
  if (known.has(name)) return known.get(name);
  open_.add(name);
  const out = [];
  for (const m of body.matchAll(new RegExp(`(?<![\\w.>])${name}\\s*=(?!=)`, 'g'))) {
    let i = m.index + m[0].length, j = i;
    for (; j < body.length && !';,'.includes(body[j]); j++) { if (body[j] === '(') j = close(body, j) - 1; else if (body[j] === '"' || body[j] === "'") { const q = body[j]; for (j++; j < body.length && body[j] !== q; j++) if (body[j] === '\\') j++; } }
    out.push(...values(body.slice(i, j), 3));
  }
  for (const m of body.matchAll(new RegExp(`\\b(Strcpy|Sprintf)\\s*\\(\\s*${name}\\s*,`, 'g'))) {
    const o = body.indexOf('(', m.index), a = split(body.slice(o + 1, close(body, o) - 1), ',').slice(1);
    if (m[1] === 'Strcpy') out.push(...values(a[0], 3));
    else for (const v of (branches(a[0]) ?? [a[0]])) { const w = values(v, 3); for (const x of w) out.push(tidy(fill(x, a.slice(1).map((y) => values(y, 3)[0])))); }
  }
  open_.delete(name);
  const good = uniq(out).filter((x) => x && !x.includes('‹'));
  const found = good.length ? good.slice(0, 8) : null;
  known.set(name, found);
  return found;
}
/** What pline() does to a finished zh line (nhi18n_tidy). */
export const tidy = (t) => t.replace(/的的/g, '的').replace(/(?<=[\u2018-\u201d\u2026\u3000-\u9fff\uff00-\uffef]) +(?=[\u2018-\u201d\u2026\u3000-\u9fff\uff00-\uffef])/g, '').replace(/(?<=[\u3400-\u9fff\u300d\uff09])([.!?])$/, (m, c) => ({ '.': '。', '!': '！', '?': '？' })[c]);
function values(s, depth = 0) {
  s = s.trim();
  while (/^\(/.test(s)) { // casts and brackets
    const e = close(s, 0), inside = s.slice(1, e - 1), after = s.slice(e).trim();
    if (!after) s = inside.trim(); else if (/^(const\s+)?(unsigned\s+)?(char|long|int|genericptr_t|schar)\s*\**$/.test(inside.trim())) s = after; else break;
  }
  const b = depth < 6 && branches(s);
  if (b) return uniq(b.flatMap((x) => values(x, depth + 1)));
  const lit = literal(s);
  if (lit !== null) return [/[A-Za-z]{2}/.test(lit) ? `[EN:${lit}]` : lit];
  const m = /^([A-Za-z_]\w*)\s*\(/.exec(s);
  if (m && close(s, m[0].length - 1) === s.length) {
    const f = m[1], a = split(s.slice(m[0].length, -1), ','), one = (i) => values(a[i] ?? '', depth + 1);
    const verb = (x) => { const two = branches(x ?? ''); if (two) return uniq(two.flatMap(verb)); const w = /^_\s*\(([\s\S]*)\)$/.exec((x ?? '').trim()), l = literal(w ? w[1].trim() : x ?? ''); return l !== null ? [tr(l, 'verb')] : values(x ?? '', depth + 1); };
    if (f === '_') { const l = literal(a.join(',')); return l !== null ? [tr(l)] : one(0).map((x) => { const e = /^\[EN:([\s\S]*)\]$/.exec(x); return e ? tr(e[1]) : x; }); }
    if (f === 'NC_') { const c = literal(a[0]), l = literal(a[1] ?? ''); if (l !== null) return [tr(l, c)]; const t = /^([A-Za-z_]\w*)\s*\[/.exec((a[1] ?? '').trim()); return (t && table(t[1], c)) || values(a[1] ?? '', depth + 1).map((v) => (typeof v === 'string' && v.startsWith('[EN:') ? tr(v.slice(4, -1), c) : v)); }
    if (f === 'N_') return [tr(literal(a[0]) ?? a[0])];
    if (/^(Monnam|mon_nam|a_monnam|Amonnam|Adjmonnam|m_monnam|noit_mon_nam|noit_Monnam|mon_nam_too|l_monnam|some_mon_nam|Some_Monnam|x_monnam|pmname|mon_pmname|rndmonnam|bogusmon|k_monnam)$/i.test(f)) return [MON];
    if (/^(y_monnam|YMonnam)$/i.test(f)) return ['你的小狗'];
    if (/^(shkname|Shknam|shk_your|Shk_Your|noit_shkname)$/i.test(f)) return [/your/i.test(f) ? '你的' : '店主甲'];
    if (/^s_suffix$/.test(f)) return one(0).map((x) => x + '的');
    if (/^(upstart|the|The|an|An|A|just_an|makeplural|makesingular|strip_newline|lcase|ucase|visctrl|simpleonames|ansimpleoname|thesimpleoname|fakename|highc|bare_artifactname|genders)$/.test(f)) return one(0);
    if (/^(otense|vtense|locomotion|stagger|makeplural)$/.test(f)) return verb(a[1]);
    if (/^(Tobjnam|Yobjnam2|yobjnam|aobjnam|Doname2_verb)$/.test(f)) { const v = literal(a[1] ?? ''); const n = /^[yY]/.test(f) ? '你的' + OBJ : OBJ; return /^\(\s*(const )?char \*\s*\) 0$|^0$/.test(a[1] ?? '0') ? [n] : (v !== null ? [n + tr(v)] : verb(a[1]).map((x) => n + x)); }
    if (/^(yname|Yname2|ysimple_name|Ysimple_name2)$/.test(f)) return ['你的' + OBJ];
    if (/^(xname|cxname|cxname_singular|doname|Doname2|doname_with_price|doname_vague_quan|singular|killer_xname|short_oname|paydoname|simple_typename|corpse_xname|obj_typename|actualn|distant_name|mshot_xname|minimal_xname|bare_xname|Tobj|xname_flags)$/.test(f)) return [OBJ];
    if (/^(body_part|mbodypart)$/.test(f)) return [PART[(a[a.length - 1] || '').trim()] ?? '身体'];
    if (/^(mhe|mshe)$/.test(f)) return ['它']; if (/^mhim$/.test(f)) return ['它']; if (/^mhis$/.test(f)) return ['它']; if (/^noit_mh(e|im|is)$/.test(f)) return ['它'];
    if (/^(hcolor|rndcolor)$/.test(f)) { const v = one(0); return v[0]?.startsWith('‹') || !v[0] ? ['红色'] : v; }
    if (/^(hliquid|waterbody_name)$/.test(f)) return one(0);
    if (/^(surface)$/.test(f)) return ['地面']; if (f === 'ceiling') return ['天花板'];
    if (/^plur$/.test(f)) return ['']; if (f === 'currency') return ['金币'];
    if (f === 'exclam') return ['！']; if (f === 'align_gname' || f === 'u_gname' || f === 'a_gname') return ['提尔'];
    if (/^nhi18n_/.test(f)) return one(a.length - 1);
  }
  if (/^\d+$/.test(s)) return [s];
  if (/^(Something|something)$/.test(s)) return ['某物']; if (/^(Someone|someone)$/.test(s)) return ['某人'];
  if (/^helm_simple_name\(/.test(s)) return ['头盔']; if (/^cloak_simple_name\(/.test(s)) return ['斗篷'];
  if (/(\bmname$)|^PM_DISPLAY_NAME\(/.test(s)) return [MON]; if (/^P_NAME\(/.test(s)) return ['长剑'];
  if (/^OBJ_NAME\(/.test(s)) return [OBJ]; if (/\.expl(anation)?$/.test(s)) return ['陷坑'];
  if (/^[A-Za-z_]\w*$/.test(s)) { const v = assigned(s); if (v) return v; const c = new RegExp(`\\b${s}\\s*\\[\\s*\\]\\s*=\\s*(N_\\()?\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(whole); if (c) return [tr(decode(c[2]))]; }
  { const a = /^([A-Za-z_]\w*)\s*\[/.exec(s), v = a && close(s, a[0].length - 1) >= s.length - 14 && table(a[1]); if (v) return v; }
  return [`‹${s.replace(/\s+/g, ' ').slice(0, 40)}›`];
}

// ---- putting them in ----------------------------------------------------------
const SPEC = /%(?:(\d+)\$)?([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?(?:l|h|z)*([sdiucxXo%])/g;
export function fill(format, vals) {
  let n = 0;
  return format.replace(SPEC, (m, pos, fl, w, prec, c) => {
    if (c === '%') return '%';
    const i = pos ? +pos - 1 : n++;
    if (prec === '0') return '';
    return c === 's' || c === 'c' ? (vals[i] ?? '‹?›') : (/^\d+$/.test(vals[i] ?? '') ? vals[i] : '7');
  });
}
const PREFIX = { You: '你', Your: '你的', You_feel: '你感觉', You_cant: '你无法', pline_The: '', There: '', You_hear: '你听到', You_see: '你看到' };
const EPRE = { You: 'You ', Your: 'Your ', You_feel: 'You feel ', You_cant: "You can't ", pline_The: 'The ', There: 'There ', You_hear: 'You hear ', You_see: 'You see ' };
const PRINT = /\b(pline|You|Your|You_feel|You_cant|pline_The|There|You_hear|You_see|verbalize|Norep|Sprintf|Strcpy|Strcat|livelog_printf|custompline|urgent_pline|yn|ynq|y_n|paranoid_query|You_buf|pline_xy|yn_function|raw_printf|putstr|add_menu)\s*\(/g;

/** Every message of a file: { line, call, id, format, vals: [[...]...] } */
export function messages(file) {
  const s = strip(fs.readFileSync(path.join(root, 'src', file), 'latin1')), out = [];
  whole = s;
  const ends = [0, ...[...s.matchAll(/^\}/gm)].map((m) => m.index), s.length];
  for (const m of s.matchAll(PRINT)) {
    { const k = ends.findIndex((e) => e > m.index); const b = s.slice(ends[k - 1], ends[k]); if (b !== body) { body = b; known = new Map(); } }
    const open = m.index + m[0].length - 1, end = close(s, open), call = m[1];
    const a = split(s.slice(open + 1, end - 1), ',');
    for (let i = 0; i < Math.min(a.length, 3); i++) {
      let forms = [a[i]]; for (let k = 0; k < 4; k++) forms = forms.flatMap((f) => branches(f) ?? [f.replace(/^\(([\s\S]*)\)$/, (x, y) => (close(x, 0) === x.length ? y.trim() : x))]);
      const ids = forms.map((f) => { const g = /^(_|NC_)\s*\(/.exec(f); if (!g || close(f, g[0].length - 1) !== f.length) return null; const p = split(f.slice(g[0].length, -1), ','); const l = literal(p[p.length - 1]); return l === null ? null : { id: l, ctx: g[1] === 'NC_' ? literal(p[0]) : null }; }).filter(Boolean);
      if (!ids.length) continue;
      const line = s.slice(0, m.index).split('\n').length, vals = a.slice(i + 1).map((x) => values(x));
      for (const x of ids) out.push({ line, call, ...x, vals });
      break;
    }
  }
  return out;
}
/** The sentences of one message: every word the code passes is seen once. */
export function sentences(m) {
  const zh = (m.ctx && catalog.get(`${m.ctx}\u0004${m.id}`)) ?? catalog.get(m.id);
  if (zh === undefined) return null;
  const n = Math.min(8, Math.max(1, ...m.vals.map((v) => v.length))), out = [];
  for (let k = 0; k < n; k++) {
    const t = fill(zh, m.vals.map((v) => v[Math.min(k, v.length - 1)])), p = PREFIX[m.call] ?? '';
    out.push(tidy(p && t.startsWith(p) ? t : p + t));
  }
  return uniq(out);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = args.length ? args : fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.c') && !/^nhi18n|^wh/.test(f)).sort();
  let bad = 0;
  if (changed) {
    const now = catalog, was = readCatalog(execFileSync('git', ['show', `${changed}:src/nhi18n_catalog.h`], { cwd: root, encoding: 'latin1', maxBuffer: 1 << 28 }));
    for (const f of files) {
      catalog = was; const before = messages(f).map((m) => sentences(m));
      catalog = now; const after = messages(f);
      after.forEach((m, i) => {
        const a = before[i] ?? ['(英文)'], b = sentences(m) ?? ['(英文)'];
        if (JSON.stringify(a) !== JSON.stringify(b)) console.log(`${f}:${m.line}  ${m.id}\n  - ${a.join(' / ')}\n  + ${b.join(' / ')}`);
      });
    }
    process.exit(0);
  }
  // what a sentence never has: a particle, a pronoun or a copula twice, a passive in a passive
  const FAULT = /了了(?!解)|被被|你的你|感觉感觉|是是|是被(?!生物)|无法无法/;
  const seen = new Set();
  for (const f of files) {
    for (const m of messages(f)) {
      if (!/%/.test(m.id) && !plain) continue;
      const t = sentences(m), key = m.id + JSON.stringify(t);
      if (seen.has(key)) continue; seen.add(key);
      if (check) {
        const hit = (t ?? []).filter((x) => FAULT.test(x));
        if (hit.length) { bad++; console.log(`${f}:${m.line}  ${m.id}\n  ${hit.slice(0, 3).join(' / ')}`); }
        continue;
      }
      console.log(`${f.slice(0, -2)}:${m.line}\t${(EPRE[m.call] ?? '') + m.id.replace(/\n/g, '\\n')}\t${t ? t.join(' / ').replace(/\n/g, '\\n') : '(无译文)'}`);
    }
  }
  if (check) console.log(bad ? `${bad} messages to look at` : 'no known fault');
  process.exit(bad ? 1 : 0);
}
