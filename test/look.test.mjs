import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {lookAt, lookDeck, lookLines, smallType, changedSlides, changedLines, LIMITS} from '../lib/look.mjs';
import {create} from '../bin/create.mjs';
import {validate} from '../bin/validate.mjs';
import {verify} from '../bin/verify.mjs';
import {finalize} from '../bin/finalize.mjs';
import {raceOrExit} from './helpers/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;

const at = (x, y, w, h) => ({box: {x, y, w, h}, ink: {x, y, w, h}});
const row = (over = {}) => ({n: 1, kind: 'text', role: 'Body', slot: null, text: 'Four tills', lines: 1, size: 14, anim: null, painted: false, sides: 0, ...at(40, 200, 60, 17), ...over});
const title = text => row({slot: 'title', role: 'H1', text, size: 26, ...at(40, 34, 300, 32)});
const foot = row({slot: 'source', role: 'Caption', text: 'Source: till records', size: 12, ...at(40, 514, 200, 14)});
const low = row({kind: 'bar', text: '', painted: true, role: null, ...at(40, 440, 400, 30)});
const paint = (over = {}) => row({kind: 'paint', text: '', role: null, painted: true, ...over});
const slide = (...rows) => ({name: 'today', rows: [title('How the tills work today'), low, foot, ...rows]});
const rules = s => lookAt(s).map(f => f.rule);

test('look: a slide that keeps the rules has nothing to say', () => {
  assert.deepEqual(lookAt(slide(row())), []);
});

test('look: any title passes, because the deck and its reader decide the kind', () => {
  for (const t of ['Where the money goes', 'Four offices run charts on three systems before two more join', 'The gap is $124,000', 'Four places to start']) assert.deepEqual(rules({name: 'a', rows: [title(t), low, foot]}), [], t);
});

test('look: empty space above the footer is a finding from sixty pixels, on wide slides only', () => {
  const s = (y, extra = {}) => ({name: 'a', rows: [title('Where the money goes'), row(at(40, y, 100, 17)), foot], ...extra});
  assert.deepEqual(rules(s(514 - LIMITS.below - 17)), ['space']);
  assert.deepEqual(rules(s(514 - LIMITS.below - 17 + 1)), []);
  assert.match(lookAt(s(300))[0].say, /197 px/);
  assert.deepEqual(rules(s(300, {h: 1242})), [], 'a document page may end early');
});

test('look: boxes are a finding once four of them hold most of the words', () => {
  const card = (i, text) => [paint(at(40 + i * 220, 180, 200, 120)), row({text, ...at(50 + i * 220, 190, 120, 17)})];
  const four = [0, 1, 2, 3].flatMap(i => card(i, 'one two three four'));
  assert.deepEqual(rules(slide(...four)), ['boxes']);
  assert.match(lookAt(slide(...four))[0].say, /4 boxes hold 100% of the words/);
  assert.deepEqual(rules(slide(...four, row({text: 'eight more words that stand on the slide', ...at(40, 400, 300, 17)}))), []);
  assert.deepEqual(rules(slide(...four.slice(0, 6))), []);
  const arrows = [0, 1, 2].map(i => paint({kind: 'arrow', painted: false, ...at(242 + i * 220, 240, 16, 2)}));
  assert.deepEqual(rules(slide(...four, ...arrows)), [], 'a few words in each stop of a flow are fine');
  const wordy = [0, 1, 2, 3].flatMap(i => card(i, 'one two three four five six seven eight nine ten eleven'));
  assert.deepEqual(rules(slide(...wordy, ...arrows)), ['boxes'], 'a paragraph in each stop is a wall of cards again');
});

test('look: a text of three lines and a sixth type size are findings', () => {
  assert.deepEqual(rules(slide(row({lines: 3, text: 'a b c d e f g h i j k l m n o'}))), ['long']);
  assert.deepEqual(rules(slide(...[10, 11, 12, 15, 26, 30].map(size => row({size})))), ['size']);
});

test('look: a stripe on one side is struck; a hairline and an arrow are not stripes', () => {
  assert.deepEqual(rules(slide(row({sides: 1, painted: true, ...at(40, 200, 200, 60)}))), ['struck']);
  assert.deepEqual(rules(slide(paint(at(30, 195, 3, 34)), row())), ['struck']);
  assert.deepEqual(rules(slide(paint({kind: 'line', painted: false, ...at(30, 195, 2, 76)}), row())), ['struck']);
  assert.deepEqual(rules(slide(paint({kind: 'line', painted: false, ...at(30, 195, 1, 76)}), row())), []);
  assert.deepEqual(rules(slide(paint({kind: 'arrow', painted: false, ...at(30, 195, 2, 76)}), row())), []);
  const leg = paint({kind: 'line', painted: false, ...at(30, 195, 2, 76)});
  assert.deepEqual(rules(slide(paint({kind: 'line', painted: false, ...at(10, 194, 21, 2)}), leg, row())), [], 'a leg of an elbow connector is not a stripe');
  const mark = paint({kind: 'line', painted: false, ...at(30, 195, 2, 76)});
  assert.deepEqual(rules(slide(paint(at(20, 270, 400, 20)), mark, row())), [], 'a marker that stands on its bar is not a stripe');
  assert.deepEqual(rules(slide(paint(at(20, 180, 400, 120)), mark, row())), ['struck'], 'a line beside a text on a panel is one');
});

test('look: still text on something that animates is a finding, whatever lies over or beside it is not', () => {
  const moving = paint({anim: 'pop', ...at(30, 190, 240, 60)});
  assert.deepEqual(rules(slide(moving, row())), ['motion']);
  assert.deepEqual(rules(slide(moving, row({anim: 'pop'}))), []);
  assert.deepEqual(rules(slide(row(), moving)), []);
  assert.deepEqual(rules(slide({...moving, kind: 'line', painted: false}, row())), []);
});

test('look: a cover and a divider are read for stripes and motion only', () => {
  assert.deepEqual(rules({name: 'cover', rows: [row({slot: 'title', role: 'Title', text: 'One till system', size: 44, ...at(40, 160, 600, 96)})]}), []);
});

test('look: the lines name each slide once, and small type once for the deck', () => {
  const slides = [slide(row({lines: 3, size: 8.5, text: 'patient communication'})), {...slide(row({size: 9, text: 'by hand'})), name: 'plan'}];
  assert.deepEqual(smallType(slides), {8.5: 2, 9: 2});
  const lines = lookLines(lookDeck(slides), smallType(slides));
  assert.match(lines[0], /4 words under 10 px \(8\.5 px: 2, 9 px: 2\)/);
  assert.match(lines[1], /^slide 1 today: 1 text of three lines or more/);
  assert.equal(lines.length, 2);
  assert.deepEqual(lookLines(lookDeck([slide(row())])), []);
});

test('look: a comparison with the last build names the slides that changed, by name and never by id noise', () => {
  const deck = (...slides) => ({slides: slides.map(([name, text], k) => ({name, id: `s${k}`, els: [{id: `r${k}`, slot: 'title', text}, {x: 1, text: 'same'}]}))});
  const moved = changedSlides(deck(['today', 'A'], ['plan', 'B'], ['old', 'C']), deck(['today', 'A'], ['new', 'D'], ['plan', 'B2']));
  assert.deepEqual(moved, {changed: [{name: 'plan', rows: 1}], added: ['new'], gone: ['old'], same: 1});
  assert.deepEqual(changedLines(moved), ['1 slide as it was', 'changed plan (1 row)', 'added new', 'gone old']);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-look-'));
const model = (text = 'A row') => ({format: 'slides', density: 'speaker', title: 'look probe',
  master: [{id: 'foot', footer: 1, right: 60, y: 506, w: 'auto', role: 'Label', nowrap: 1, text: 'PROBE'}],
  slides: [{name: 'today', textOnly: true, els: [{x: 60, y: 200, w: 300, role: 'Body', nowrap: 1, text}]}, {name: 'plan', textOnly: true, els: [{x: 60, y: 440, w: 300, role: 'Body', nowrap: 1, text: 'The plan'}]}]});

live('look: verify reports what it finds as advice, never as a failure, and names what moved since the last build', async () => {
  const file = path.join(tmp, 'deck.html'), last = path.join(tmp, 'last.html');
  fs.writeFileSync(file, create(model()).html); fs.writeFileSync(last, create(model('Another row')).html);
  const r = await raceOrExit(verify(file, {out: path.join(tmp, 'out'), webkit: false, before: last}), 60000, 'look: verify');
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.deepEqual(r.look.slides.map(s => [s.name, s.finds.map(f => f.rule)]), [['today', ['space']], ['plan', []]]);
  assert.deepEqual(r.moved, {changed: [{name: 'today', rows: 1}], added: [], gone: [], same: 1});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'out', 'results.json'), 'utf8')).look, r.look);
  const scoped = await raceOrExit(verify(file, {out: path.join(tmp, 'out2'), webkit: false, slides: ['2']}), 60000, 'look: scoped');
  assert.deepEqual(scoped.look.slides.map(s => s.name), ['plan']);
});

test('look: finalize carries the advice on its verify stage and compares with the deck it revises, even when it writes over it', async () => {
  const m = path.join(tmp, 'model.json'), out = path.join(tmp, 'final.html');
  fs.writeFileSync(m, JSON.stringify(model())); fs.writeFileSync(out, create(model('Another row')).html);
  let given;
  const verifyFn = async (file, opts) => { given = opts; return {ok: true, errors: [], warnings: [], skipped: [], look: {slides: [], small: {}}}; };
  const r = await finalize(m, {out, from: out, verifyFn, log: () => {}});
  assert.equal(r.ok, true, JSON.stringify(r.stages));
  assert.deepEqual(r.stages[2].look, {slides: [], small: {}});
  assert.equal(given.before.slides[0].els[0].text, 'Another row', 'the build it replaces, read before create wrote over it');
});

test('design: the fifteen rules are numbered, named, short and about no one deck', () => {
  const doc = read('docs/design.md');
  const found = doc.split('\n').filter(l => /^\d+\. \*\*/.test(l));
  assert.equal(found.length, 15);
  assert.deepEqual(found.map(l => parseInt(l, 10)), found.map((_, k) => k + 1));
  for (const l of found) assert.match(l, /^\d+\. \*\*[A-Z][^*.]{3,30}\.\*\* /, l.slice(0, 50));
  assert.match(found[8], /bottom line, a takeaway or a plain description/, 'the author picks the kind of title');
  assert.doesNotMatch(found[8], /\bseven\b|\bnever\b|\bmust\b/, 'and no limit rides on it');
});

test('design: the frame in docs/design.md is a model that validates, with its margin and its sizes', () => {
  const doc = read('docs/design.md'), frame = JSON.parse(doc.match(/```json\n([\s\S]*?)```/)[1]);
  const kit = JSON.parse(read('examples/styles/dark/style.json'));
  const sizes = {Title: [44, 48], H1: [26, 32], Stat: [30, 34], H2: [16, 21], Body: [14, 20], Caption: [12, 16], Label: [10, 13], Supertitle: [10, 13]};
  for (const [role, [size, lh]] of Object.entries(sizes)) { assert.ok(doc.includes(`${size} / ${lh}`), `${role} ${size} / ${lh}`); Object.assign(kit.roles[role], {size, lh}); }
  const {deck} = create({format: 'slides', title: 'Frame', ...frame, slides: [{name: 'today', layout: 'page', textOnly: true, els: [
    {slot: 'title', text: 'How orders reach the kitchen'}, {slot: 'subtitle', text: 'Four systems pass each order on.'}, {x: 40, y: 440, w: 300, role: 'Body', nowrap: 1, text: 'One row'}, {slot: 'source', text: 'Till records'}]}]}, {style: {...kit, margin: 40}});
  const v = validate(deck);
  assert.deepEqual([v.errors, v.warnings], [[], []]);
});

test('design: SKILL.md sends the author to the rules before the plan, and nothing in it argues with them', () => {
  const doc = read('SKILL.md'), plan = doc.slice(doc.indexOf('### Step 1'), doc.indexOf('### Step 2'));
  assert.match(plan, /\(docs\/design\.md\)/);
  assert.match(doc.slice(doc.indexOf('### Step 5'), doc.indexOf('### Step 6')), /`look`[\s\S]*--before/);
  for (const [f, old] of [['SKILL.md', /rows or tiles|tiles per row|`pop` \(stats, tiles, images\)/], ['docs/editor.md', /`pop` \(stats, tiles, images\)|tile then caption/]]) assert.doesNotMatch(read(f), old, f);
});
