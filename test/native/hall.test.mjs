#!/usr/bin/env node
/*
 * The end of a game (protocol/hall.md): asked once, before anything is written; n leaves no score and no grave; y leaves
 * both, and the score list knows all earlier games; a later game finds the grave, once.
 *
 *   test/native/build.sh && node test/native/hall.test.mjs
 */
import fs from 'node:fs';
import { Session } from './lib.mjs';

const dir = '/nethack_data';
const checks = [];
const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`); };
const graves = () => fs.readdirSync(dir).filter((f) => f.startsWith('bon'));
const record = () => { try { return fs.readFileSync(`${dir}/record`, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const env = (seed, keep) => ({ WH_ROLE: 'samurai', WH_NAME: `Hero${seed}`, WH_SEED: String(seed), NETHACKOPTIONS: '!color,pettype:none', ...(keep ? { WH_KEEP_DATA: '1' } : {}) });
const touch = () => { for (const f of ['record', 'logfile', 'xlogfile']) if (!fs.existsSync(`${dir}/${f}`)) fs.writeFileSync(`${dir}/${f}`, ''); };

/** Plays until the engine exits: act() is what is done when it waits for a command, yn(question) the answers. */
async function play(s, act, yn, pick = () => []) {
  const seen = [];
  let evs = [];
  for (let i = 0; i < 400 && !s.exited; i++) {
    const r = s.lastBatch.findLast((e) => e.type === 'REQ');
    if (r) evs = await s.send(JSON.stringify({ v: 1, type: 'RESP', kind: r.kind, corr: r.id, ...(r.kind === 'PROMPT_YN' ? { ch: yn(r.data.q, s.lastBatch) } : { items: pick(s.lastBatch) }) }));
    else evs = await act(s, i);
    seen.push(...evs);
  }
  return seen;
}
const one = (evs, kind) => evs.filter((e) => e.kind === kind);

/** A game that counts: the hero prays until the god has had enough. */
async function prayed(seed, end, keep) {
  const s = new Session(env(seed, keep));
  await s.start(); touch();
  const evs = await play(s, (g) => g.send('a {"a":"pray"}'), (q, batch) => (batch.some((e) => e.kind === 'LAST_WORD') ? end : 'y'));
  await s.close();
  return evs;
}
{
  const a = await prayed(1, 'n', false);
  check('a death is asked about once', one(a, 'LAST_WORD').length === 1, JSON.stringify(a.slice(-3)));
  check('the first level keeps no grave, and it says so', one(a, 'LAST_WORD')[0]?.data.grave === false);
  check('n: the game stops with no score and no grave', !one(a, 'GAME_SCORE').length && one(a, 'EXIT').length === 1 && !record().length && !graves().length, JSON.stringify([record(), graves()]));
  const names = [];
  for (const seed of [2, 3, 4, 5, 6]) {
    const b = await prayed(seed, 'y', true), sc = one(b, 'GAME_SCORE');
    names.push(`Hero${seed}`);
    check(`game ${seed} is scored`, sc.length === 1 && sc[0].data.points >= 0 && sc[0].data.cause && sc[0].data.mode === 'normal', JSON.stringify(sc[0]?.data));
  }
  const log = fs.readFileSync(`${dir}/xlogfile`, 'utf8');
  check('the log of games knows all five, and not the one taken back', names.every((n) => log.includes(`name=${n}\t`) || log.includes(`name=${n}:`)) && !log.includes('name=Hero1'), log);
}
// ---- graves, in debug mode (a level at will; there the engine asks whether to save and to read them)
async function grave(seed, level, die, more = {}, then = []) {
  const s = new Session({ ...env(seed, true), ...more });
  // the cursed -3 dagger, when it is asked what to leave
  let did = 0;
  const pick = (batch) => (batch.some((e) => e.kind === 'HEIRLOOM' || (e.type === 'REQ' && then.length + did)) ? batch.filter((e) => e.kind === 'MENU_ITEM' && /匕首|dagger/.test(e.data.text)).map((e) => ({ item_id: e.data.item_id, count: -1 })) : []);
  await s.start(); touch();
  const yn = (q, batch) => (batch.some((e) => e.kind === 'LAST_WORD') ? 'y' : /orce the gods/.test(q) ? 'n' : 'y');
  const steps = ['mon kill all', `item add blessed +5 long sword`, `item add cursed -3 dagger`, `level ${level}`, 'mon kill all'];
  const evs = await play(s, async (g, i) => {
    const line = steps.shift();
    if (line) return g.send('a ' + JSON.stringify({ a: 'debug', line }));
    if (then.length) { did = 1; return then.shift()(g); }
    if (!die) return g.send('__END__').then(async (e) => { await g.close(); return e; });
    return g.send('a {"a":"pray"}');
  }, yn, pick);
  await s.close();
  return { evs, s };
}
{
  const { evs: a, s: lastGame } = await grave(11, 3, true), file = one(a, 'GAME_SCORE')[0]?.data.grave;
  check('a hero who dies on level 3 leaves a grave there', file === 'bonD0.3' && graves().includes(file), JSON.stringify([one(a, 'GAME_SCORE')[0]?.data, graves()]));
  check('what is left to a later hero is asked once, without the gold', one(a, 'HEIRLOOM').length === 1, '');
  check('and told with the score', /dagger/.test(one(a, 'GAME_SCORE')[0]?.data.heirloom ?? ''), JSON.stringify(one(a, 'GAME_SCORE')[0]?.data));
  const at = lastGame.events.findLast((e) => e.kind === 'INTERACT').data;
  const dbg = (line) => (g) => g.send('a ' + JSON.stringify({ a: 'debug', line }));
  const b = (await grave(12, 3, false, {}, [dbg(`tp ${at.hx} ${at.hy}`), (g) => g.type(','), dbg('identify'), dbg('item list')])).evs, g = one(b, 'GRAVE');
  check('the level says who rests there', one(b, 'MESSAGE').some((m) => /A chill runs through you\.\s+Hero11 rests here\./.test(m.data.text)), JSON.stringify(one(b, 'MESSAGE').map((m) => m.data.text)));
  check('a later hero finds it', g.length === 1 && g[0].data.file === 'bonD0.3' && g[0].data.usable === true, JSON.stringify(g));
  const said = JSON.stringify(b.filter((e) => e.kind === 'MESSAGE' || /INV/.test(e.kind)));
  check('the heirloom is there, with its name and no curse on it', /h - a -3 dagger named Hero11's heirloom/.test(said), said.slice(-3000));
  check('and then it is gone', !graves().includes('bonD0.3'), graves().join());
  const c = (await grave(13, 3, false)).evs;
  check('the one after finds an ordinary level', !one(c, 'GRAVE').length);
}
console.log(`${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
