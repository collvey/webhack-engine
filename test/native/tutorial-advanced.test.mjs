#!/usr/bin/env node
/*
 * collvey/webhack-client#84 (tracker collvey/WebHack-Steam#84): play the
 * advanced stations of the tutorial (13-26 of dat/tut-1.des, then tut-2) on
 * the native engine, with keys only, after a quick pass through the
 * compulsory route.
 *
 *   test/native/build.sh && node test/native/tutorial-advanced.test.mjs [role]
 *
 * Checks what each station needs from the engine: the boulder moves, the
 * cursed armour comes off after the scroll, rocks burden and can be dropped
 * in part, things can be thrown and fired through the bars, the box holds a
 * wand that shows three secret doors, food can be eaten off the floor,
 * running and the ring over the lava work, the spellbook teaches light, the
 * stairs room is behind a secret door, the potion shows objects, the squeeze
 * past the boulders needs an empty pack, the trap door leads to tut-2, and
 * the stairs lead back.
 */
import { startWalk } from './tutorial-walker.mjs';

const role = process.argv[2] || 'valkyrie';
const w = await startWalk(role);
const { type, go, log, pos, interact, status, shown, opened, check, s } = w;
const mark = () => log.length;
const since = (n, re) => log.slice(n).some((m) => re.test(m));
const tail = (n) => log.slice(n).join(' | ').slice(-200);
const pending = (kind) => w.last.some((e) => e.type === 'REQ' && (!kind || e.kind === kind));
const resp = (kind, extra) => w.send(JSON.stringify({ v: 1, type: 'RESP', kind, corr: w.last.findLast((e) => e.type === 'REQ').id, ...extra }));
const ext = async (cmd) => { await w.send('k 35'); return resp('GETLIN', { text: cmd }); };
/** Answer the menu that is up with the entries whose text matches. */
const pick = (re) => resp('MENU_SELECT', { items: w.last.filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable && re.test(e.data.text)).map((e) => ({ item_id: e.data.item_id, count: -1 })) });
const pickup = async (re) => { await type(','); if (pending('MENU_SELECT')) await pick(re); };
/** Inventory letter of the thing last picked up whose line matches. */
const letter = (re) => log.filter((m) => /^[a-zA-Z] - /.test(m) && re.test(m)).at(-1)?.[0];
const ESC = 'k 27';

await w.compulsory();
check('the compulsory route ends at (23,16)', pos().x === 23 && pos().y === 16);
const armour = letter(role === 'monk' ? /gloves/ : /leather armor/);

// --- 13: the boulder --------------------------------------------------------
let m = mark();
await go(25, 13);
check('station 13 engraving', since(m, /Push boulders by moving into them/));
check('a boulder at (25,12)', shown(25, 12) === '`' || shown(25, 12) === '0', `shows '${shown(25, 12)}'`);
await type('k'); await type('k');
check('two pushes move it to (25,10) and the hero to (25,11)', pos().y === 11 && since(m, /With great effort you move the boulder/));
await type('k');
check('a third push fails: the way on is east', pos().y === 11 && since(m, /You try to move the boulder, but in vain/));

// --- 14: the cursed armour and the scroll -------------------------------------
m = mark();
await go(27, 9);
check('station 14 engraving', since(m, /Take off armor with 'T'/));
await type('T');
if (pending()) await type(armour);
check('taking the armour off fails: it is cursed', since(m, /You can't\.  (It is|They are) cursed/), tail(m));
await go(23, 11);
await pickup(/scroll/);
const scroll = letter(/scroll/);
// (a Wizard may already know the scroll: the role starts with random scrolls identified)
check('the scroll is picked up, under a shuffled label unless the role knows it', !!scroll && (role === 'wizard' || !since(m, /scroll of remove curse/)), tail(m));
m = mark();
await type('r'); await type(scroll);
check('reading it helps, and no "Call it" question follows', since(m, /You feel like someone is helping you/) && !pending(), w.last.filter((e) => e.type === 'REQ').map((e) => e.kind + ' ' + JSON.stringify(e.data)).join(' '));
await type('T');
if (pending()) await type(armour);
for (let i = 0; i < 8 && !since(m, /You finish taking off|You were wearing/); i++) await type('s');
check('now the armour comes off', since(m, /You finish taking off|You were wearing/) && status().ac === 10, `AC ${status().ac}; ${tail(m)}`);
m = mark();
await go(19, 10);
check('the portal at (19,11) is displayed', since(m, /Another magic portal/) && shown(19, 11) === '^');

// --- 15: rocks, burdened, dropping part of a stack ------------------------------
m = mark();
for (const [x, y] of [[15, 5], [14, 5], [14, 4], [15, 6]]) {
  if (status().enc > 0) break;
  await go(x, y);
  await type(',');
  if (pending('PROMPT_YN')) await type('y');
}
const rocks = letter(/rocks/);
check('picking up rocks burdens the hero', status().enc > 0 && since(m, /Movement is (difficult|very hard)|movements are slowed/), `enc ${status().enc}, wt ${status().wt}/${status().wtcap}`);
await go(22, 3); await go(22, 4);
check('station 15 engravings', since(m, /Avoid being burdened/) && since(m, /Drop items with 'd'/) && since(m, /You can drop partial stacks/));
m = mark();
await type('d'); await type('5'); await type(rocks);
check('"d", a number, the letter drops that many', since(m, /You drop 5 rocks/), tail(m));
const keep = 12;
const extra = Math.ceil((status().wt - 300) / 10);
if (extra > 0) { await type('d'); for (const ch of String(extra)) await type(ch); await type(rocks); }
check('dropping most of the rest ends the burden', status().enc === 0, `enc ${status().enc}, wt ${status().wt}`);

// --- 16: throwing -------------------------------------------------------------
m = mark();
await go(25, 5);
check('station 16 engraving', since(m, /Throw items with 't'/));
await go(26, 4);
let throws = 0;
for (; throws < keep - 4 && !since(m, /You kill the yellow mold/); throws++) { await type('t'); await type(rocks); await type('k'); }
check('rocks thrown north reach the yellow mold at (26,2)', since(m, /The rock (hits|misses) the yellow mold|You kill the yellow mold/), `${throws} throws; ${tail(m)}`);
for (let i = 0; i < 3; i++) { await go(26, 3); await pickup(/rock/); await go(26, 4); if (since(m, /You kill the yellow mold/)) break; }
check('the hero was never next to the mold and took no damage from it', !since(m, /You are (stung|splashed)|passive/i));

// --- 17: the sling, the quiver, firing through the bars ---------------------------
m = mark();
await go(37, 3);
check('station 17 engravings', since(m, /Missiles, such as rocks, work better/) && since(m, /Wield the sling/));
await pickup(/sling/);
const sling = letter(/sling/);
await type('w'); await type(sling);
check('the sling is wielded', since(m, /sling \(weapon in hand\)/), tail(m));
await type('Q'); await type(rocks);
check('rocks go into the quiver', since(m, /rocks? \(in quiver/), tail(m));
await go(36, 1); await go(35, 4); await go(33, 4); await go(31, 2);
check('the engravings on firing, the quiver and waiting', since(m, /Use 'f' to fire missiles/) && since(m, /Use 'Q' to put items in it/) && since(m, /You can wait a turn with '\.'/));
// the wolf stays on its square, in line with the firing row (collvey/webhack-client#120)
check('the wolf is on (29,2), behind the iron bars', shown(29, 2) === 'd' && shown(30, 2) === '#', `${[1, 2, 3, 4].map((y) => shown(29, y)).join('')} ${shown(30, 2)}`);
m = mark();
let shots = 0;
// With an empty quiver "f" asks "What do you want to throw?". That question is a request, and a
// request is answered (Esc as its answer); a bare Esc key leaves it open and the game waits on.
for (; shots < 6; shots++) { await type('f'); if (!pending('PROMPT_YN') || !/direction/.test(w.last.findLast((e) => e.type === 'REQ').data.q)) { for (let i = 0; i < 4 && pending(); i++) await type(String.fromCharCode(27)); break; } await type('h'); }
// a role that fires volleys (a Samurai) can empty the quiver in fewer than three commands
check('"f" fires west through the bars at the wolf', (shots >= 3 || since(m, /You have no ammunition readied/)) && since(m, /rock (hits|misses) the wolf/), `${shots} shots; ${tail(m)}`);
const t0 = status().turn;
await type('.');
check('"." waits: at most a turn passes and the hero stays put', status().turn - t0 <= 1 && pos().x === 31 && pos().y === 2, `${status().turn - t0}`);
check('the wolf cannot get out', !since(m, /The wolf bites/));

// --- 18: the box and the wand ------------------------------------------------------
m = mark();
await go(39, 6);
check('station 18 engraving', since(m, /You loot containers with #loot/));
await go(41, 6);
check('a large box that can be looted and tipped', interact().here.some((h) => h.k === 'obj' && /large box/.test(h.n) && h.acts.includes('loot') && h.acts.includes('tip')));
await ext('loot');
await type('y');
check('#loot opens it and asks what to do', pending('MENU_SELECT') && w.last.some((e) => e.kind === 'MENU_ITEM' && /take something out/.test(e.data.text)));
await pick(/take something out/);
check('it holds one wand', w.last.filter((e) => e.kind === 'MENU_ITEM' && e.data.selectable && /wand/.test(e.data.text)).length === 1, w.last.filter((e) => e.kind === 'MENU_ITEM').map((e) => e.data.text).join(' / '));
await pick(/wand/);
const wand = letter(/wand/);
check('the wand is taken out', !!wand, tail(m));
await go(45, 6);
check('engravings on #tip and zapping', since(m, /Containers can also be emptied with #tip/) && since(m, /Magic wands are used with 'z'/));
await type('z'); await type(wand);
const found = ['39,2', '38,8', '46,9'].filter((k) => { const [x, y] = k.split(',').map(Number); return /[+|.\-]/.test(shown(x, y)) && shown(x, y) !== ' ' && interact() && true && (shown(x, y) === '+' || shown(x, y) === '|' || shown(x, y) === '.'); });
check('zapping it shows three secret doors: (39,2), (38,8), (46,9)', found.length === 3 && !pending(), `${found.join(' ')}; ${w.last.filter((e) => e.type === 'REQ').map((e) => e.kind).join(' ')}`);
for (const k of found) opened.add(k);

// --- 20: eating (north, through the door the wand showed) ---------------------------
m = mark();
await go(48, 1);
check('station 20 engraving', since(m, /Use 'e' to eat edible things/));
await go(50, 3);
check('three kinds of food on one square', interact().here.filter((h) => h.k === 'obj' && h.acts.includes('eat')).length === 3, interact().here.filter((h) => h.k === 'obj').map((h) => h.n).join(', '));
await type('e');
for (let i = 0; i < 3 && pending('PROMPT_YN') && !/apple/.test(w.last.findLast((e) => e.type === 'REQ').data.q); i++) await type('n');
const mEat = mark();
check('"e" offers what is on the floor, one by one', pending('PROMPT_YN') && /apples? here; eat (it|one)/.test(w.last.findLast((e) => e.type === 'REQ').data.q), w.last.findLast((e) => e.type === 'REQ')?.data.q);
await type('y');
check('the apple is eaten, and old food is never "rotten" in the tutorial', since(mEat, /Core dumped|This apple is delicious|Delicious/) && !since(mEat, /Rotten food|Blecch/), tail(mEat));

// --- 19: running and travel -----------------------------------------------------------
m = mark();
await go(34, 9);
check('station 19 engraving', since(m, /You can run by prefixing a movement key with 'G'/));
const t1 = status().turn;
await type('G'); await type('h');
check('G + west runs the corridor to its corner in one command', pos().x === 29 && pos().y === 9 || pos().x === 29, JSON.stringify(pos()));
if (pos().y < 16) { await type('G'); await type('j'); }
check('and on to the bottom of the corridor', pos().x === 29 && pos().y === 16, `${JSON.stringify(pos())} in ${status().turn - t1} turns`);
await go(35, 15);
check('the travel engraving in the room at the end', since(m, /Travel across the level with '_'/));
await type('_');
check('"_" asks for a place on the map', w.last.some((e) => e.kind === 'GETPOS'));
await w.send(ESC);

// --- 21: two weapons ----------------------------------------------------------------------
m = mark();
await go(43, 13); await pickup(/knife|shito/); // a Samurai calls a knife a shito
await go(43, 14); await pickup(/dagger/);
await go(43, 11); await go(43, 16);
check('station 21 engravings', since(m, /Use 'X' to use two weapons at once/) && since(m, /Swap weapons quickly with 'x'/));
const knife = letter(/knife|shito/);
const dagger = letter(/dagger/);
check('a knife and a second dagger were picked up', !!knife && !!dagger);
m = mark();
await type('w'); await type(dagger);
await type('x');
await type('w'); await type(knife);
check('wield, "x", wield: a weapon in each hand', interact().self.hands === true, `${JSON.stringify(interact().self)}; ${tail(m)}`);
const can = interact().self.acts.includes('twoweapon');
await type('X');
check(can ? '"X" starts two-weapon combat' : 'this role cannot fight with two weapons, and "X" says so', can ? interact().self.twoweap === true : interact().self.twoweap === false, tail(m));
if (interact().self.twoweap) await type('X');

// --- 22: the ring over the lava -----------------------------------------------------------
m = mark();
await go(48, 7);
await pickup(/ring/);
const ring = letter(/ring/);
await go(48, 12);
check('station 22: a ring, and lava ahead', !!ring && since(m, /Put on accessories with 'P'/) && shown(48, 13) === '}', `${shown(48, 13)}`);
// collvey/webhack-engine#60: without the ring the lava puts the hero back at the lesson's door
{
  const inv = interact().self;
  const hp0 = status().hp, m60 = mark();
  let back = 0;
  for (let i = 0; i < 20; i++) {
    await go(48, 12); await type('j');
    if (pos().x === 47 && pos().y === 11) back++;
  }
  check('station 22: walking into the lava 20 times puts the hero back at the door (47,11) every time', back === 20 && since(m60, /you are back at the start of this lesson/), `${back}/20; ${tail(m60)}`);
  check('and it costs nothing: hit points and the ring are kept', status().hp === hp0 && JSON.stringify(interact().self) === JSON.stringify(inv) && !since(m60, /into flame|would have killed|solid land/i), `hp ${status().hp}/${hp0}`);
  await go(48, 12);
}
await type('P'); await type(ring);
if (pending('PROMPT_YN')) await type('r');
check('putting it on lifts the hero', since(m, /You start to float in the air/), tail(m));
const hp = status().hp;
await type('j'); await type('j'); await type('j');
check('the lava is crossed unharmed', pos().y === 15 && status().hp >= hp, `${JSON.stringify(pos())} hp ${status().hp}`);
await type('R');
if (pending('PROMPT_YN')) await type(ring);
check('taking it off lands the hero', since(m, /You float gently to the/), tail(m));
await go(48, 16);
check('the "Remove accessories" engraving', since(m, /Remove accessories with 'R'/));

// --- 23: the spellbook ------------------------------------------------------------------------
m = mark();
await go(57, 2);
check('station 23 engravings', since(m, /Spellcasting/) && since(m, /Use '\+' to see what spells you know/) && since(m, /Pick up the spellbook with ','/));
await pickup(/spellbook/);
const book = letter(/spellbook/);
await go(55, 2);
await type('r'); await type(book);
for (let i = 0; i < 60 && !since(m, /You (learn|add) |too much to comprehend|You know .* quite well/); i++) await type('s');
check('reading the spellbook teaches light', since(m, /You (learn|add) (the )?"light"/), tail(m));
await go(53, 2);
check('the "cast" engraving', since(m, /Use 'Z' to cast a spell/));
await type('Z');
check('"Z" lists light', pending('MENU_SELECT') && w.last.some((e) => e.kind === 'MENU_ITEM' && /^light /.test(e.data.text)));
m = mark();
await pick(/^light /);
if (pending()) await w.send(ESC);
const enough = status().pwmax >= 5;
check(enough ? 'with 5 or more energy the spell is attempted' : 'with less than 5 energy the engine says so', enough ? !since(m, /You don't have enough energy/) : since(m, /You don't have enough energy to cast that spell/), `Pw max ${status().pwmax}; ${tail(m)}`);

// --- 24: the stairs room behind a secret door ----------------------------------------------------
m = mark();
await go(57, 6);
let searches = 0;
for (; searches < 300 && !since(m, /You find a hidden door/); searches++) await type('s');
check('searching at (57,6) finds the door of the stairs room', since(m, /You find a hidden door/), `${searches} searches`);
opened.add('57,7');
await go(58, 9);
check('station 24: the engraving, and stairs down at (58,10)', since(m, /Use '>' to go down the stairs/) && shown(58, 10) === '>');

// --- 25: the potion ----------------------------------------------------------------------------------
m = mark();
await go(72, 2);
check('station 25 engraving', since(m, /You 'quaff' potions with 'q'/));
await pickup(/potion/);
const potion = letter(/potion/);
await type('q'); await type(potion);
check('the potion shows objects and lets the player browse the map', since(m, /You detect the presence of objects/) && w.last.some((e) => e.kind === 'GETPOS'), tail(m));
{
  // browse has TER_DETECT (16) and TER_OBJ (4) set; an ordinary getpos says 0 (collvey/webhack-client#126)
  const g = w.last.filter((e) => e.kind === 'GETPOS' && e.data.active).pop();
  check('the GETPOS event says the player is browsing detected objects', !!g && (g.data.browse & 20) === 20, JSON.stringify(g?.data));
}
await w.send(ESC);
check('Esc ends the browsing', !pending() && pos().x === 72);

// --- 26: carrying too much, dropping many things, the trap door ------------------------------------------
m = mark();
await go(69, 12);
check('station 26 engraving', since(m, /Can't get through\?  You're carrying too much/));
await go(71, 15);
check('the "Drop multiple items" engraving on the way', since(m, /Drop multiple items with 'D'/));
check('three boulders in a row at (71..73,16)', [71, 72, 73].every((x) => ['`', '0'].includes(shown(x, 16))));
m = mark();
await type('j');
check('with things in the pack there is no way past the boulder', pos().y === 15 && since(m, /You try to move the boulder, but in vain/) && !since(m, /squeeze yourself/), tail(m));
await type('D');
check('"D" asks what kinds to drop', pending('MENU_SELECT') && w.last.some((e) => e.kind === 'MENU_ITEM' && /^All types$/.test(e.data.text)));
await pick(/^Auto-select every item$/);
if (pending('MENU_SELECT')) await pick(/./);
check('things are dropped several at a time', log.slice(m).filter((x) => /^You drop /.test(x)).length >= 3, `wt ${status().wt}; ${tail(m)}`);
if (status().wt > 0) { // armour that was put back on, a ring: take off and drop
  await type('T'); if (pending()) await type(armour);
  for (let i = 0; i < 8; i++) await type('s');
  await type('D'); if (pending('MENU_SELECT')) await pick(/^Auto-select every item$/); if (pending('MENU_SELECT')) await pick(/./);
}
m = mark();
await type('j'); await type('l'); await type('l');
check('with an empty pack the hero squeezes past all three', pos().x === 73 && pos().y === 16 && log.slice(m).filter((x) => /you can squeeze yourself into a small/.test(x)).length === 3, `${JSON.stringify(pos())}; ${tail(m)}`);
check('the trap door at (73,15) is not displayed', shown(73, 15) !== '^');
m = mark();
const fell = m;
await type('k');
check('it drops the hero to the second level', since(m, /A trap door opens up under you/) && status().dlvl === 2, `Dlvl ${status().dlvl}; ${tail(m)}`);

// --- tut-2: the stairs up, the portal ------------------------------------------------------------------------
const walkTo = async (t) => { for (let i = 0; i < 40; i++) { const dx = Math.sign(t.x - interact().hx), dy = Math.sign(t.y - interact().hy); if (!dx && !dy) return; await type({ '-1,-1': 'y', '0,-1': 'k', '1,-1': 'u', '-1,0': 'h', '1,0': 'l', '-1,1': 'b', '0,1': 'j', '1,1': 'n' }[`${dx},${dy}`]); } };
// A map coordinate (x,y) of tut-2.des is level square (x+33, y+7). The hero
// lands on a random square, which may be the stairs or the portal square
// (a trap is not sprung by arriving on it), so those two are not searched
// for on the map: they are checked where the level file puts them.
const up = { x: 2 + 33, y: 2 + 7 };
const portal = { x: 11 + 33, y: 5 + 7 };
const at = (p) => interact().hx === p.x && interact().hy === p.y;
check('the second level shows stairs up and a portal where tut-2.des puts them', (at(up) || s.game.ch(up.x, up.y) === '<') && (at(portal) || s.game.ch(portal.x, portal.y) === '^'), `(${interact().hx},${interact().hy}) '${s.game.ch(up.x, up.y)}' '${s.game.ch(portal.x, portal.y)}'`);
m = mark();
await walkTo({ x: up.x - 1, y: up.y - 1 });
check('the "<" engraving next to the stairs', since(fell, /Use '<' to go up the stairs/), tail(fell));
await walkTo(up);
await type('<');
check('"<" leads back to the first level, onto its stairs at (58,10)', status().dlvl === 1 && pos().x === 58 && pos().y === 10, `Dlvl ${status().dlvl} ${JSON.stringify(pos())}`);
await type('>');
check('">" goes down again, onto the stairs', status().dlvl === 2 && interact().hx === up.x && interact().hy === up.y, `Dlvl ${status().dlvl}`);
await walkTo({ x: portal.x - 1, y: portal.y });
await type('l');
await type('y'); // the portal asks first (collvey/webhack-client#114)
const code = await s.close();
check('the portal of the second level ends the tutorial', s.events.filter((e) => e.kind === 'NOTE' && e.data.id === 'tutorial-exit').length === 1 && code === 0, `status ${code}`);

process.exit(w.summary());
