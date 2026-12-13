// test/native/build.sh: assemble the data archive of the native build.
// Text members come from the committed archive; the binary ones (every level,
// quest.dat, dungeon) are the natively built files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDlb, writeDlb } from '../../scripts/i18n/dlb.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.argv[2];
const native = new Map();
for (const f of fs.readdirSync(path.join(out, 'tree/lev'))) native.set(f, fs.readFileSync(path.join(out, 'tree/lev', f)));
native.set('quest.dat', fs.readFileSync(path.join(out, 'tree/dat/quest.dat')));
native.set('dungeon', fs.readFileSync(path.join(out, 'tree/dat/dungeon')));

const members = readDlb(path.join(root, 'sys/wasm/nhdat')).entries
  .filter((e) => e.fname !== 'Directory')
  .map((e) => ({ fname: e.fname, data: native.get(e.fname) ?? e.data }));
for (const [fname, data] of native) if (!members.some((m) => m.fname === fname)) members.push({ fname, data });
const missing = members.filter((m) => m.fname.endsWith('.lev') && !native.has(m.fname)).map((m) => m.fname);
if (missing.length) throw new Error('levels not rebuilt natively: ' + missing.join(', '));
fs.writeFileSync(path.join(out, 'run/nhdat'), writeDlb(members));
fs.writeFileSync(path.join(out, 'run/dungeon'), native.get('dungeon'));
console.log(`   ${members.length} members, ${native.size} rebuilt natively`);
