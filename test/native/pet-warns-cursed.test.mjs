#!/usr/bin/env node
/*
 * A pet beside a cursed object warns once, and the object is known to be
 * cursed from then on; nothing is said of objects that are not cursed.
 *
 *   test/native/build.sh && node test/native/pet-warns-cursed.test.mjs
 */
import { Session, Game } from './lib.mjs';

const checks = [];
function check(name, ok, detail = '') {
  checks.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const WARN = /(growls|roars|hisses|squeaks|screeches|buzzes|grunts|snorts|wails|shrieks|gurgles|burbles|rattles its bones) at |shies away from |warns you about |对着|避开了|提醒你当心/;

async function game(env = {}) {
  const s = new Session({ WH_ROLE: 'valkyrie', WH_RACE: 'human', WH_NAME: 'Tester', WH_SEED: '1', ...env });
  await s.start();
  const req = () => s.lastBatch.findLast((e) => e.type === 'REQ');
  const g = { s };
  g.hero = () => { const d = s.events.filter((e) => e.kind === 'INTERACT').at(-1).data; return { x: d.hx, y: d.hy }; };
  g.dbg = async (line) => {
    let evs = await s.send('a ' + JSON.stringify({ a: 'debug', line }));
    let all = [...evs];
    for (let i = 0; i < 6 && req(); i++) {
      const r = req();
      evs = await s.send(JSON.stringify(r.kind === 'PROMPT_YN' ? { v: 1, type: 'RESP', kind: r.kind, corr: r.id, ch: 'y' } : { v: 1, type: 'RESP', kind: r.kind, corr: r.id, selected: [] }));
      all = all.concat(evs);
    }
    return all;
  };
  g.put = async (what) => {
    const made = JSON.stringify(await g.dbg('item add ' + what));
    const letter = (made.match(/"([a-zA-Z]) - /) || [])[1];
    if (!letter) throw new Error(`no letter for ${what}: ${made.slice(0, 300)}`);
    return s.send('a ' + JSON.stringify({ a: 'drop', inv: letter }));
  };
  g.text = (evs) => evs.filter((e) => e.kind === 'MESSAGE').map((e) => e.data.text);
  g.wait = async (n) => { let all = []; for (let i = 0; i < n; i++) all = all.concat(g.text(await s.type('s'))); return all; };
  g.look = async (x, y) => (await s.send('l ' + JSON.stringify({ x, y }))).find((e) => e.kind === 'LOOKAT')?.data;
  /** nobody but the hero (the game starts with a kitten) */
  g.alone = async () => {
    for (const p of [...JSON.stringify(await g.dbg('mon list')).matchAll(/<\s*(\d+),\s*(\d+)>/g)]) await g.dbg(`mon kill ${p[1]} ${p[2]}`);
  };
  /** only this pet, beside the hero */
  g.pet = async (what) => {
    await g.alone();
    return g.dbg(`mon add ${what} tame`);
  };
  /** what lies here, as the hero names it from the next square */
  g.names = async () => { const h = g.hero(); return JSON.stringify((await g.s.events.filter((e) => e.kind === 'INTERACT').at(-1)).data.here.map((e) => e.n)) + h.x; };
  return g;
}

{ // a pile underfoot: the one cursed object is named, once
  const g = await game();
  await g.alone();
  let said = [];
  for (const o of ['uncursed dagger', 'cursed ring of adornment', 'blessed small shield']) said = said.concat(g.text(await g.put(o)));
  await g.pet('little dog');
  said = said.concat(await g.wait(20));
  const w = said.filter((t) => WARN.test(t));
  check('a dog growls at the cursed ring, once', w.length === 1 && /growls at .*ring\.$/.test(w[0]), JSON.stringify(w));
  check('named as it looked before: no "cursed" in the warning', w[0] && !/cursed/.test(w[0]));
  const here = await g.names();
  check('the ring is known to be cursed', /cursed [^"]*ring/.test(here), here);
  check('the others are not marked', !/(uncursed|blessed)[^"]*(dagger|shield)/.test(here), here);
}
{ // nothing cursed: silence
  const g = await game();
  let said = [];
  for (const o of ['uncursed dagger', 'blessed ring of adornment']) said = said.concat(g.text(await g.put(o)));
  await g.pet('kitten');
  said = said.concat(await g.wait(30));
  check('no warning where nothing is cursed', !said.some((t) => WARN.test(t)), JSON.stringify(said.filter((t) => WARN.test(t))));
}
{ // two cursed objects, a cat; then a pony, which has no such voice
  const g = await game();
  await g.pet('kitten');
  let said = g.text(await g.put('cursed dagger')).concat(g.text(await g.put('cursed helmet')), await g.wait(10));
  let w = said.filter((t) => WARN.test(t));
  check('a cat growls at both of two cursed objects', w.length === 2 && w.every((t) => /growls at/.test(t)), JSON.stringify(w));
  await g.pet('pony');
  said = g.text(await g.put('cursed small shield')).concat(await g.wait(10));
  w = said.filter((t) => WARN.test(t));
  check('a pony snorts, only at what is new', w.length === 1 && /snorts at .*shield/.test(w[0]), JSON.stringify(w));
}
{ // no pet: nothing
  const g = await game();
  await g.alone();
  const said = g.text(await g.put('cursed dagger')).concat(await g.wait(10));
  check('without a pet nothing is told', !said.some((t) => WARN.test(t)) && !/cursed/.test(await g.names()), await g.names());
}
{ // a blindfolded hero sees neither pet nor object; seeing again, he is told
  const g = await game();
  await g.alone();
  await g.put('cursed dagger');
  await g.dbg('item equip blindfold');
  await g.dbg('mon add little dog tame');
  let said = await g.wait(10);
  check('blind: nothing is told', !said.some((t) => WARN.test(t)), JSON.stringify(said.filter((t) => WARN.test(t))));
}
{ // hallucinating: no true warning
  const g = await game();
  await g.alone();
  const made = JSON.stringify(await g.dbg('item add potion of hallucination'));
  await g.s.type('q');
  await g.s.send(JSON.stringify({ v: 1, type: 'RESP', kind: g.s.lastBatch.findLast((e) => e.type === 'REQ')?.kind, corr: g.s.lastBatch.findLast((e) => e.type === 'REQ')?.id, ch: made.match(/"([a-zA-Z]) - /)[1] }));
  await g.put('cursed dagger');
  await g.dbg('mon add little dog tame');
  const said = await g.wait(10);
  const state = JSON.stringify(g.s.events).includes('Hallu') || JSON.stringify(g.s.events).includes('hallu');
  check('hallucinating: nothing is told', state && !said.some((t) => WARN.test(t)), `hallucinating ${state}`);
}
{ // food the pet wants on top of a curse: it eats, and says nothing before
  const g = await game();
  await g.alone();
  await g.put('cursed dagger');
  await g.put('uncursed tripe ration');
  const h = g.hero();
  // the hero two steps away, the dog between him and the pile
  const map = new Game(g.s.events), free = (x, y) => map.ch(x, y) === '.';
  const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]].find(([a, b]) => free(h.x + a, h.y + b) && free(h.x + 2 * a, h.y + 2 * b));
  await g.dbg(`tp ${h.x + 2 * dx} ${h.y + 2 * dy}`);
  let said = g.text(await g.dbg(`mon add little dog at ${h.x + dx} ${h.y + dy} tame`));
  for (let i = 0; i < 15 && !said.some((t) => / (eats|devours) /.test(t)); i++) said = said.concat(await g.wait(1));
  const eat = said.findIndex((t) => / (eats|devours) /.test(t)), warn = said.findIndex((t) => WARN.test(t));
  check('food first: no warning before it has eaten', eat >= 0 && (warn < 0 || warn > eat), JSON.stringify(said));
}
{ // the same pile under the hero: the pet cannot get at the food, and warns
  const g = await game();
  await g.alone();
  await g.put('cursed dagger');
  await g.put('uncursed tripe ration');
  await g.dbg('mon add little dog tame');
  const said = await g.wait(10);
  check('food under the hero does not keep it quiet', said.filter((t) => WARN.test(t)).length === 1, JSON.stringify(said));
}
{ // a priest knows by himself
  const g = await game({ WH_ROLE: 'priest' });
  await g.pet('little dog');
  const said = g.text(await g.put('cursed dagger')).concat(await g.wait(10));
  check('a priest needs no warning', !said.some((t) => WARN.test(t)));
}
{ // nearly every monster can be a pet: each warns in its own voice, with the note its sound goes by
  const kinds = [
    ['large dog', 'growls at', 'growl'], ['jaguar', 'growls at', 'growl'], ['leocrotta', 'growls at', 'growl'], ['large cat', 'growls at', 'cat'],
    ['baby red dragon', 'roars at', 'roar'], ['owlbear', 'roars at', 'roar'], ['sewer rat', 'squeaks at', 'squeak'], ['raven', 'screeches at', 'screech'],
    ['cobra', 'hisses at', 'hiss'], ['killer bee', 'buzzes at', 'buzz'], ['hill orc', 'grunts at', 'grunt'], ['ice troll', 'grunts at', 'grunt'],
    ['white unicorn', 'snorts at', 'snort'], ['shade', 'wails at', 'wail'], ['jabberwock', 'burbles at', 'gurgle'], ['skeleton', 'rattles its bones at', 'bones'],
    ['dwarf', 'warns you about', 'voice'], ['hobbit', 'warns you about', 'voice'], ['red naga', 'warns you about', 'voice'],
    ['giant beetle', 'shies away from', 'shy'], ['human zombie', 'shies away from', 'shy'], ['stone golem', 'shies away from', 'shy'], ['fire elemental', 'shies away from', 'shy'],
  ];
  const wrong = [];
  for (const [what, verb, id] of kinds) {
    const g = await game();
    await g.alone();
    await g.put('cursed dagger');
    await g.put('cursed helmet');
    const from = g.s.events.length;
    const made = g.text(await g.dbg(`mon add ${what} tame`)).join(' ');
    for (let i = 0; i < 12 && !g.s.events.slice(from).some((e) => e.kind === 'NOTE' && /^pet-warn-/.test(e.data.id)); i++) await g.wait(1);
    const evs = g.s.events.slice(from);
    const w = g.text(evs).filter((t) => WARN.test(t)), notes = evs.filter((e) => e.kind === 'NOTE' && /^pet-warn-/.test(e.data.id));
    const h = g.hero();
    if (!(w.length === 2 && w.every((t) => t.includes(verb)) && notes.length === 1 && notes[0].data.id === 'pet-warn-' + id && notes[0].data.x === h.x && notes[0].data.y === h.y))
      wrong.push([what, made, w, notes.map((n) => n.data)]);
  }
  check(`${kinds.length} kinds of pet warn, each in its own voice, one note for two objects`, !wrong.length, JSON.stringify(wrong));
}
{ // Chinese
  const g = await game({ WH_LANG: 'zh-CN' });
  await g.pet('kitten');
  const said = g.text(await g.put('cursed dagger')).concat(await g.wait(5));
  const w = said.filter((t) => WARN.test(t));
  check('in Chinese', w.length === 1 && w[0] === '小猫对着匕首低吼。', JSON.stringify(w));
  check('and the name', /诅咒的匕首/.test(await g.names()), await g.names());
}
const bad = checks.filter((c) => !c).length;
console.log(bad ? `${bad} of ${checks.length} failed` : `all ${checks.length} passed`);
process.exit(bad ? 1 : 0);
