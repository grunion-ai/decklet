import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {projects, withProject} from './helpers/projects.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tpl = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-resize-'));
const SVG = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/></svg>';
const PIC = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="teal"/></svg>';
const ROWS = {
  box: {x: 100, y: 300, w: 200, h: 100, bg: 'var(--accent)'},
  tile: {x: 340, y: 300, w: 120, h: 80, tile: 1, role: 'Body', align: 'center', text: '42'},
  text: {x: 60, y: 80, w: 400, role: 'Body', text: 'One line of body text'},
  chip: {x: 60, y: 140, w: 'auto', role: 'Label', p: 'chip', nowrap: 1, bg: 'var(--box)', text: 'chip'},
  icon: {x: 500, y: 90, w: 24, h: 24, svg: SVG},
  image: {x: 600, y: 80, w: 160, h: 90, img: PIC, alt: 'teal'},
  logo: {x: 800, y: 90, h: 32, logo: PIC, aspect: 2, alt: 'mark'},
  named: {x: 560, y: 220, h: 32, logo: PIC, aspect: 2, name: 'Zyntora'},
  donut: {x: 500, y: 300, w: 80, donut: 40},
  right: {right: 60, y: 220, w: 120, h: 40, bg: 'var(--box)'},
  corner: {x: 936, y: 516, w: 24, h: 24, bg: 'var(--accent)'},
  line: {x: 100, y: 460, line: [300, 460], h: 3},
};
const NAMES = Object.keys(ROWS), at = n => NAMES.indexOf(n);
const model = (rows = Object.values(ROWS), more = {}) => ({w: 960, h: 540, title: 'resize', slides: [{els: rows}], ...more});
const session = (name, m, body, size = {width: 1280, height: 800}) => withProject(pw, name, async ({context}) => {
  const f = path.join(tmp, `${name}-${Math.random().toString(36).slice(2)}.html`); fs.writeFileSync(f, create(m).html);
  const p = await (await context({viewport: size})).newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(pathToFileURL(f).href); await p.waitForSelector('#canvas .el');
  const h = {
    pick: (...ks) => p.evaluate(ks => { sel.clear(); ks.forEach(k => sel.add(k)); render(); }, ks),
    handles: () => p.evaluate(() => [...canvas.querySelectorAll('.h.rz')].map(a => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return {k: a.dataset.rz, x, y, size: r.width, hit: document.elementFromPoint(x, y) === a}; })),
    corner: k => p.evaluate(k => { const r = nodeOf(k).getBoundingClientRect(); return [r.right, r.bottom]; }, k),
    row: k => p.evaluate(k => JSON.parse(JSON.stringify(slide().els[k])), k),
    scale: () => p.evaluate(() => canvas.getBoundingClientRect().width / W),
    point: (x, y) => p.evaluate(([x, y]) => { const c = canvas.getBoundingClientRect(), s = c.width / W; return [c.left + x * s, c.top + y * s]; }, [x, y]),
    chosen: () => p.evaluate(() => [...sel]),
    drag: async (k, dx, dy) => { const a = (await h.handles()).find(a => a.k === String(k)), s = await h.scale(), x = Math.round(a.x), y = Math.round(a.y); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(Math.round(x + dx * s), Math.round(y + dy * s), {steps: 4}); await p.mouse.up(); },
    click: async (x, y, key) => { const [a, b] = await h.point(x, y); if (key) await p.keyboard.down(key); await p.mouse.click(a, b); if (key) await p.keyboard.up(key); },
  };
  await body(p, h); assert.deepEqual(errs, []);
});

test('resize handle: drawn on the canvas for the selection, hidden while presenting, never inside a row', () => {
  assert.match(tpl, /if\(!sel\.size\|\|present\(\)\|\|drag&&drag\.mode==='band'/);
  assert.match(tpl, /body\.present \.h\{display:none!important\}/);
  assert.doesNotMatch(tpl, /\.el \.h\{/, 'a row with overflow:hidden clipped its own handle');
});

for (const name of projects().filter(n => n !== 'embedded')) live(`resize handle (${name}): every kind of row shows one, on its bottom right corner, where a pointer can reach it, at two window sizes`, async () => {
  for (const size of [{width: 1280, height: 800}, {width: 760, height: 520}]) await session(name, model(undefined, {master: [{id: 'foot', x: 60, y: 500, w: 300, role: 'Label', text: 'A master row'}]}), async (p, h) => {
    for (const k of [...NAMES.filter(n => n !== 'line').map(at), 'm:foot']) {
      await h.pick(k); const hs = await h.handles(), who = `${typeof k === 'number' ? NAMES[k] : k} at ${size.width}px`, [x, y] = await h.corner(k);
      assert.deepEqual(hs.map(a => [a.k, a.hit]), [[String(k), true]], who); assert.ok(Math.abs(hs[0].size - 13) < 1, `${who}: ${hs[0].size}px on screen`);
      const far = Math.hypot(hs[0].x - x, hs[0].y - y); assert.ok(far <= (k === at('corner') ? 20 : 2), `${who}: ${far}px from the corner`);
      if (k !== at('corner')) assert.equal(await p.evaluate(k => { const d = nodeOf(k), r = d.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && d.contains(e); }, k), true, `${who}: its middle can still be grabbed`);
    }
    await h.pick(at('line')); assert.deepEqual(await h.handles(), [], 'a line keeps its two point handles');
    assert.equal(await p.evaluate(() => canvas.querySelectorAll('.h.pt').length), 2);
  }, size);
});

live('resize handle: it moves the right and the bottom edge and leaves the other two where they were', async () => session('chromium', model([ROWS.box]), async (p, h) => {
  await h.pick(0); await h.drag(0, -20, 10); let r = await h.row(0); assert.deepEqual([r.x, r.y, r.w, r.h], [100, 300, 180, 110]);
  await h.drag(0, -900, -900); r = await h.row(0); assert.deepEqual([r.x, r.y, r.w, r.h], [100, 300, 20, 10], 'it stops at the smallest size');
  const before = await p.evaluate(() => { Object.assign(slide().els[0], {x: 100, y: 300, w: 200, h: 100}); save(); return JSON.stringify(slide().els[0]); });
  await h.pick(0); await h.drag(0, 30, 30); await p.keyboard.press('Control+z'); assert.equal(JSON.stringify(await h.row(0)), before, 'one drag is one undo step');
}));

live('resize handle: rows that size themselves keep their own rules', async () => session('chromium', model(undefined, {master: [{id: 'foot', x: 60, y: 500, w: 300, role: 'Label', text: 'A master row'}]}), async (p, h) => {
  const pull = async (n, dx, dy) => { await h.pick(at(n)); await h.drag(at(n), dx, dy); return h.row(at(n)); };
  let r = await pull('text', 40, 30); assert.deepEqual([r.w, r.h], [440, undefined], 'a text row changes its width, the height keeps fitting the words');
  r = await pull('icon', 16, 16); assert.deepEqual([r.w, r.h], [40, 40], 'an icon');
  r = await pull('image', 40, 20); assert.deepEqual([r.w, r.h], [200, 110], 'an image');
  r = await pull('donut', 20, 5); assert.deepEqual([r.x, r.y, r.w, r.h], [500, 300, 100, undefined], 'a ring stays round');
  r = await pull('logo', 16, 8); assert.deepEqual([r.h, r.col], [40, 80], 'a logo grows its slot');
  r = await pull('named', 0, 8); assert.deepEqual([r.h, r.w], [40, undefined], 'a named logo');
  r = await pull('right', -20, 0); assert.deepEqual([r.right, r.w, r.x], [80, 100, undefined], 'a right-anchored row keeps its anchor and its left edge');
  await h.pick(at('chip')); const wide = await p.evaluate(k => Math.ceil(canvas.querySelector(`[data-n="${k}"]`).getBoundingClientRect().width / (canvas.getBoundingClientRect().width / W) - .01), at('chip')); await h.drag(at('chip'), 30, 0);
  assert.equal((await h.row(at('chip'))).w, wide + 30, 'an auto-width chip starts from the width it shows');
  await h.pick('m:foot'); await h.drag('m:foot', 20, 0);
  const fork = await p.evaluate(() => slide().els.at(-1)); assert.deepEqual([fork.override, fork.w], ['foot', 320], 'a master row changes on this slide only');
  assert.equal(await p.evaluate(() => deck.master[0].w), 300);
}));

live('resize handle: with several rows selected each has its own, and it resizes that row alone', async () => session('chromium', model([{x: 100, y: 100, w: 100, h: 50, bg: '#888'}, {x: 300, y: 250, w: 100, h: 50, bg: '#444'}, {x: 100, y: 200, w: 200, role: 'Body', text: 'words'}, {x: 100, y: 400, line: [400, 400], h: 3}]), async (p, h) => {
  await h.pick(0, 1, 2, 3); assert.deepEqual((await h.handles()).map(a => [a.k, a.hit]), [['0', true], ['1', true], ['2', true]], 'a line has none in a selection of several');
  for (const k of [0, 1, 2]) { const a = (await h.handles())[k], [x, y] = await h.corner(k); assert.ok(Math.hypot(a.x - x, a.y - y) <= 2, `row ${k}`); }
  const was = await Promise.all([1, 2, 3].map(h.row)); await h.drag(0, 60, 40);
  const r = await h.row(0); assert.deepEqual([r.x, r.y, r.w, r.h], [100, 100, 160, 90]);
  assert.deepEqual(await Promise.all([1, 2, 3].map(h.row)), was, 'the others stay as they were'); assert.deepEqual(await h.chosen(), [0, 1, 2, 3], 'and all stay selected');
  await p.keyboard.press('Control+z'); assert.equal((await h.row(0)).w, 100);
  await h.click(150, 120); await h.click(350, 275, 'Shift');
  assert.deepEqual(await h.chosen(), [0, 1], 'a shift-click adds a row');
}));

live('selection: a second click on the same spot, or an alt-click, reaches the row underneath; a double-click still edits', async () => {
  const rows = [{x: 0, y: 0, w: 960, h: 540, bg: 'var(--box)'}, {x: 100, y: 100, w: 300, h: 100, bg: 'var(--card)'}, {x: 100, y: 100, w: 300, h: 100, role: 'Body', text: 'Words that cover the card'}];
  await session('chromium', model(rows), async (p, h) => {
    await h.click(250, 150); assert.deepEqual(await h.chosen(), [2]);
    await p.waitForTimeout(600); await h.click(250, 150); await p.waitForTimeout(400); assert.deepEqual(await h.chosen(), [1], 'the card under the words');
    await h.drag(1, 40, 20); let r = await h.row(1); assert.deepEqual([r.w, r.h], [340, 120], 'and it resizes by pointer alone');
    const [x, y] = await h.point(200, 150), s = await h.scale();
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 20 * s, y, {steps: 3}); await p.mouse.up();
    assert.deepEqual([(await h.row(1)).x, (await h.row(2)).x], [120, 100], 'a press inside the row you dug out drags that row');
    await p.waitForTimeout(600); await h.click(150, 120); await p.waitForTimeout(400); assert.deepEqual(await h.chosen(), [2], 'a click somewhere else takes the top row again');
    await p.keyboard.press('Escape'); await h.click(250, 150, 'Alt'); assert.deepEqual(await h.chosen(), [1], 'alt-click goes straight there');
    await h.click(250, 150, 'Alt'); assert.deepEqual(await h.chosen(), [0]); await h.click(250, 150, 'Alt'); assert.deepEqual(await h.chosen(), [2], 'and round to the top');
    await p.waitForTimeout(600); const [a, b] = await h.point(250, 150); await p.mouse.dblclick(a, b); await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => canvas.querySelector('[contenteditable="true"]')?.dataset.n), '2', 'a double-click edits the words');
    assert.equal(await p.evaluate(() => canvas.querySelectorAll('.h').length), 0, 'no handle while a row is being typed in');
  });
});

live('resize handle: rows that share a corner each keep a handle a pointer can reach', async () => session('chromium', model([{x: 100, y: 100, w: 300, h: 100, bg: 'var(--card)'}, {x: 100, y: 100, w: 300, h: 100, role: 'Body', text: 'Words on the card'}, {x: 200, y: 120, w: 200, h: 80, bg: '#888'}]), async (p, h) => {
  await h.pick(0, 1, 2); assert.deepEqual((await h.handles()).map(a => [a.k, a.hit]), [['0', true], ['1', true], ['2', true]]);
  await h.drag(0, 40, 20); assert.deepEqual([await h.row(0), await h.row(1), await h.row(2)].map(r => [r.w, r.h]), [[340, 120], [300, 100], [200, 80]]);
}));

live('resize handle: on a large screen the rounded corner of the slide leaves it whole, and a row lifted by its own css does not cover it', async () => {
  for (const size of [{width: 2560, height: 1300}, {width: 2560, height: 1440}, {width: 1280, height: 800}]) await session('chromium', model([{x: 0, y: 0, w: 960, h: 540, bg: 'var(--box)'}, {x: 700, y: 400, w: 260, h: 140, bg: '#888'}, {x: 100, y: 100, w: 200, h: 80, bg: '#444', css: 'z-index:9'}]), async (p, h) => {
    for (const k of [0, 1, 2]) {
      await h.pick(k); const [a] = await h.handles(); assert.equal(a.hit, true, `${k} at ${size.width}x${size.height}`);
      assert.ok(await p.evaluate(([x, y, r]) => [[-r, -r], [r, -r], [-r, r], [r, r]].every(([dx, dy]) => document.elementFromPoint(x + dx, y + dy)?.classList.contains('rz')), [a.x, a.y, a.size / 2 - 3]), `${k}: every part of it at ${size.width}x${size.height}`);
    }
  }, size);
});

live('resize handle: the toolbar keeps off the handle of a thin rule near the top, and a press on it stops the second click', async () => session('chromium', model([{x: 100, y: 20, w: 300, h: 2, bg: '#888'}, {x: 100, y: 200, w: 300, h: 100, bg: 'var(--card)'}, {x: 100, y: 200, w: 300, h: 100, role: 'Body', text: 'Words on the card'}]), async (p, h) => {
  await h.pick(0); assert.ok(await p.evaluate(() => { const t = tb.getBoundingClientRect(), r = canvas.querySelector('.h.rz').getBoundingClientRect(); return !tb.hidden && (t.top >= r.bottom || t.bottom <= r.top); }));
  await h.pick(); await h.click(250, 250); await p.waitForTimeout(600); await h.click(250, 250); await p.locator('#tb-colors .sw').nth(1).click(); await p.waitForTimeout(400);
  assert.deepEqual(await h.chosen(), [2], 'the words you coloured stay selected'); assert.ok((await h.row(2)).color);
}));

live('resize handle: a ring keeps its corner and a named logo keeps its width', async () => {
  await session('chromium', model([{x: 500, y: 200, w: 80, donut: 40}, {x: 560, y: 60, h: 32, logo: PIC, aspect: 2, name: 'Zyntora Robotics'}]), async (p, h) => {
    for (const dy of [2, 0, -2]) {
      await p.evaluate(() => { Object.assign(slide().els[0], {x: 500, y: 200, w: 80}); save(); }); await h.pick(0); await h.drag(0, 20, dy);
      const r = await h.row(0); assert.deepEqual([r.x, r.y, r.w], [500, 200, 100], `the far corner holds at ${dy}px`);
    }
    const was = JSON.stringify(await h.row(1)); await h.pick(1); await h.drag(1, 20, 0); assert.equal(JSON.stringify(await h.row(1)), was, 'sideways changes nothing');
    const [a] = await h.handles(); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 40, a.y + 20, {steps: 3}); await p.mouse.move(a.x, a.y, {steps: 3}); await p.mouse.up();
    assert.equal(JSON.stringify(await h.row(1)), was, 'out and back leaves the row as it was');
  });
});

live('resize handle: it sits on the corner as it is painted, foot lines included, and follows the window', async () => {
  const m = {...model([{x: 60, y: 200, w: 300, h: 60, bg: 'var(--box)'}, {x: 60, w: 300, role: 'Label', foot: 'left', text: 'Source line'}, {x: 60, y: 522, w: 300, role: 'Label', text: 'A note on the last line'}, {x: 400, y: 200, w: 24, h: 24, bg: '#888'}]), master: [{id: 'foot', footer: 1, right: 60, y: 500, w: 'auto', role: 'Label', nowrap: 1, text: 'Deck'}]};
  await session('chromium', m, async (p, h) => {
    const off = async k => { const [a] = await h.handles(), [x, y] = await h.corner(k); return Math.hypot(a.x - x, a.y - y); };
    await h.pick('m:foot'); assert.deepEqual(await h.handles(), [], 'the footer hugs its words, so it has nothing to drag');
    for (const k of [0, 1, 3]) { await h.pick(k); assert.ok(await off(k) <= 2, `${k}: ${await off(k)}px off the painted corner`); }
    await h.pick(1); await h.drag(1, 20, 0); const r = await h.row(1); assert.deepEqual([r.w, r.y], [320, undefined], 'a foot line keeps its seat');
    const [x, y] = await p.evaluate(() => { sel.clear(); render(); const r = nodeOf(2).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await p.mouse.dblclick(x, y); await p.waitForTimeout(400); assert.equal(await p.evaluate(() => canvas.querySelector('[contenteditable="true"]')?.dataset.n), '2', 'a line at the bottom edge still opens for typing'); await p.evaluate(() => commitEdit());
    await h.pick(3); await p.setViewportSize({width: 420, height: 700}); await p.waitForTimeout(200);
    assert.deepEqual((await h.handles()).filter(a => !a.hit), [], 'a smaller window moves them along');
  });
});

live('selection: a key right after a click acts on the row you see selected, and a double-click opens the row you dug out', async () => {
  const rows = [{x: 100, y: 100, w: 300, h: 100, bg: 'var(--card)'}, {x: 100, y: 100, w: 300, h: 100, role: 'Body', text: 'Words that cover the card'}, {x: 500, y: 100, w: 200, h: 40, role: 'Body', text: 'A label'}, {x: 480, y: 80, w: 240, h: 80, bd: '1px solid var(--line)', bg: 'transparent'}];
  await session('chromium', model(rows), async (p, h) => {
    await h.click(250, 150, 'Alt'); assert.deepEqual(await h.chosen(), [0]);
    await h.click(150, 120); await p.keyboard.press('Delete');
    assert.deepEqual(await p.evaluate(() => slide().els.map(r => r.text ?? 'box')), ['box', 'A label', 'box'], 'the words you clicked are gone, the card stays'); await p.keyboard.press('Control+z');
    await p.waitForTimeout(600); await h.click(250, 150); await p.waitForTimeout(600); await h.click(250, 150); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); await p.keyboard.press('ArrowRight');
    assert.deepEqual(await p.evaluate(() => slide().els.slice(0, 2).map(r => r.x)), [100, 102], 'the arrows keep moving one row');
    await p.keyboard.press('Escape'); await h.click(600, 120, 'Alt'); assert.deepEqual(await h.chosen(), [2]);
    await p.waitForTimeout(600); const [x, y] = await h.point(600, 120); await p.mouse.dblclick(x, y); await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => canvas.querySelector('[contenteditable="true"]')?.dataset.n), '2', 'the label under the frame');
  });
});

const BACK = {x: 0, y: 0, w: 960, h: 540, bg: 'var(--box)'}, TITLE = {x: 100, y: 80, w: 500, role: 'H1', text: 'A title'}, FAR = {x: 100, y: 300, w: 300, role: 'Body', text: 'Another row, far away'};
const press = async (p, h, x, y, {jitter = 0, button = 'left'} = {}) => { const [a, b] = await h.point(x, y); await p.mouse.move(a, b); await p.mouse.down({button}); if (jitter) await p.mouse.move(a + jitter, b); await p.mouse.up({button}); await p.waitForTimeout(650); };
const typing = p => p.evaluate(() => canvas.querySelector('[contenteditable="true"]')?.dataset.n);

live('selection: a backdrop you dug out gives way to any other row, on this slide and the next', async () => session('chromium', {...model([BACK, TITLE, FAR]), slides: [{els: [BACK, TITLE, FAR]}, {els: [BACK, TITLE, FAR]}]}, async (p, h) => {
  const s = await h.scale(), pull = async (x, y) => { const [a, b] = await h.point(x, y); await p.mouse.move(a, b); await p.mouse.down(); await p.mouse.move(a + 60 * s, b + 20 * s, {steps: 4}); await p.mouse.up(); await p.waitForTimeout(400); };
  const places = () => p.evaluate(() => slide().els.map(r => r.x));
  await press(p, h, 160, 100); await press(p, h, 160, 100); assert.deepEqual(await h.chosen(), [1], 'a second click never takes a row as big as the slide');
  await pull(160, 100); assert.deepEqual(await places(), [0, 160, 100], 'so the title you clicked twice still drags'); await p.keyboard.press('Control+z');
  await h.click(160, 100, 'Alt'); assert.deepEqual(await h.chosen(), [0], 'an alt-click does'); await pull(160, 310); assert.deepEqual(await places(), [0, 100, 160], 'the row you drag is the row that moves');
  await p.keyboard.press('Escape'); await h.click(160, 100, 'Alt'); await p.click('#next'); await h.click(700, 450, 'Shift'); assert.deepEqual(await h.chosen(), [0]);
  await pull(160, 100); assert.deepEqual(await places(), [0, 160, 100], 'nothing dug out on one slide is remembered on the next');
}));

live('selection: a slow double-click opens the row under the first press', async () => {
  const slow = async (p, h, x, y, gap) => { const [a, b] = await h.point(x, y); await p.mouse.move(a, b); for (const clickCount of [1, 2]) { await p.mouse.down({clickCount}); await p.mouse.up({clickCount}); await p.waitForTimeout(gap); } await p.waitForTimeout(300); };
  const card = [{x: 100, y: 100, w: 300, h: 120, box: 1, role: 'Body', valign: 'bottom', text: 'Words of the card'}, {x: 120, y: 110, w: 260, role: 'Body', text: 'Label on the card'}], frame = [{x: 500, y: 100, w: 200, h: 40, role: 'Body', text: 'A label'}, {x: 480, y: 80, w: 240, h: 80, bd: '1px solid var(--line)', bg: 'transparent'}];
  for (const gap of [120, 300, 400]) await session('chromium', model([...card, ...frame]), async (p, h) => {
    await press(p, h, 200, 122); await slow(p, h, 200, 122, gap); assert.equal(await typing(p), '1', `the label on the card, ${gap}ms apart`); await p.evaluate(() => commitEdit()); await p.keyboard.press('Escape');
    await h.click(600, 120, 'Alt'); await p.waitForTimeout(650); await slow(p, h, 600, 120, gap); assert.equal(await typing(p), '2', `the label under the frame, ${gap}ms apart`);
  });
});

live('selection: a hand that moves one pixel still clicks, and a right-click keeps the row', async () => session('chromium', model([{...BACK, x: 80, y: 60, w: 600, h: 120}, TITLE, FAR]), async (p, h) => {
  const steps = () => p.evaluate(() => history.length), before = await steps();
  await press(p, h, 160, 100, {jitter: 1}); await press(p, h, 160, 100, {jitter: 1}); assert.deepEqual(await h.chosen(), [0], 'the second click still reaches the row underneath');
  await press(p, h, 160, 310, {jitter: 1}); assert.deepEqual(await h.chosen(), [2], 'and a click on another row still takes it');
  await press(p, h, 160, 310, {button: 'right'}); assert.deepEqual(await h.chosen(), [2], 'a right-click stays on the row');
  assert.deepEqual([await p.evaluate(() => slide().els.map(r => r.x)), await steps()], [[80, 100, 100], before], 'nothing moved and nothing to undo');
}));

live('resize handle: in a small window a double-click anywhere on a short row opens it', async () => session('chromium', model([BACK, {x: 300, y: 200, w: 240, role: 'Body', text: 'Hello there friend'}]), async (p, h) => {
  for (const dx of [2, 6, 120, 234, 238]) for (const dy of [6, 12, 18]) {
    await p.evaluate(() => { commitEdit(); sel.clear(); render(); }); await p.waitForTimeout(20); const [x, y] = await h.point(300 + dx, 200 + dy); await p.mouse.dblclick(x, y); await p.waitForTimeout(30);
    assert.equal(await typing(p), '1', `${dx},${dy}`);
  }
}, {width: 760, height: 520}));

live('resize handle: a handle pressed twice in a row still resizes, and never opens the row it lies on', async () => session('chromium', model([{x: 100, y: 200, w: 300, role: 'Body', text: 'Words to fit'}]), async (p, h) => {
  const s = await h.scale(); await h.pick(0); const [a] = await h.handles(), x = a.x - 4;
  await p.mouse.move(x, a.y); await p.mouse.down({clickCount: 1}); await p.mouse.up({clickCount: 1}); await p.waitForTimeout(120);
  await p.mouse.down({clickCount: 2}); await p.mouse.move(x - 50 * s, a.y, {steps: 4}); await p.mouse.up({clickCount: 2});
  assert.equal(await typing(p), undefined); assert.ok(Math.abs((await h.row(0)).w - 250) <= 1, `${(await h.row(0)).w}px`);
}));

live('resize handle: a row turned or scaled by its own css resizes from its stated size', async () => {
  for (const css of ['transform:rotate(-90deg)', 'transform:rotate(12deg)', 'transform:scale(1.2)']) await session('chromium', model([{x: 300, y: 200, w: 160, h: 60, bg: '#888', css}]), async (p, h) => {
    await h.pick(0); await h.drag(0, 10, 10); const r = await h.row(0); [[r.x, 300], [r.y, 200], [r.w, 170], [r.h, 70]].forEach(([got, want]) => assert.ok(Math.abs(got - want) <= 1, `${css}: ${got}, wanted ${want}`));
  });
});

for (const name of projects().filter(n => n !== 'embedded')) live(`selection (${name}): a double-click on a master row opens its copy on this slide for typing`, async () => session(name, model([TITLE], {master: [{id: 'foot', x: 60, y: 440, w: 300, role: 'Body', text: 'On every slide'}]}), async (p, h) => {
  const c = await p.$eval('.el[data-m="foot"]', e => { const r = e.getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; });
  await p.mouse.dblclick(...c); await p.waitForTimeout(100); await p.keyboard.type('Here only'); await p.mouse.click(5, 300); await p.waitForTimeout(100);
  assert.deepEqual(await p.evaluate(() => [slide().els.at(-1), deck.master[0].text]), [{...(await p.evaluate(() => slide().els.at(-1))), override: 'foot', text: 'Here only'}, 'On every slide']);
}));

live('resize handle: the toolbar stays off the ends of a line too, on a large screen', async () => session('chromium', model([{x: 100, y: 300, line: [300, 300], h: 3}, {x: 100, y: 60, line: [100, 200], h: 3}]), async (p, h) => {
  for (const k of [0, 1]) { await h.pick(k); assert.deepEqual(await p.evaluate(() => { const t = tb.getBoundingClientRect(), all = [...canvas.querySelectorAll('.h')].map(a => a.getBoundingClientRect()); return [tb.hidden, all.length, all.filter(r => r.right > t.left && r.left < t.right && r.bottom > t.top && r.top < t.bottom).length]; }), [false, 2, 0], `line ${k}`); }
}, {width: 2560, height: 1440}));

live('resize handle: presenting, print, the sheet and the saved file carry none', async () => session('chromium', model([ROWS.box]), async (p, h) => {
  await h.pick(0); assert.equal((await h.handles()).length, 1);
  assert.equal(await p.evaluate(() => fileHtml().includes('class="h rz"')), false, 'the file');
  assert.equal(await p.evaluate(() => { dispatchEvent(new Event('beforeprint')); const n = document.querySelectorAll('#print .h').length; dispatchEvent(new Event('afterprint')); return n; }), 0, 'print');
  assert.equal(await p.evaluate(() => { sheetOpen(); const n = document.querySelectorAll('#grid .h').length; sheetClose(); return n; }), 0, 'the sheet');
  await h.pick(0); assert.equal(await p.evaluate(() => { document.body.classList.add('present'); render(); const n = canvas.querySelectorAll('.h').length; document.body.classList.remove('present'); render(); return n; }), 0, 'presenting');
}));

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
