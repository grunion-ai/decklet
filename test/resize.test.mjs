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
const ALL = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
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
    handles: () => p.evaluate(() => [...canvas.querySelectorAll('.h.rz')].map(a => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return {p: a.dataset.rz, x, y, size: r.width, hit: document.elementFromPoint(x, y) === a}; })),
    row: k => p.evaluate(k => JSON.parse(JSON.stringify(slide().els[k])), k),
    scale: () => p.evaluate(() => canvas.getBoundingClientRect().width / W),
    point: (x, y) => p.evaluate(([x, y]) => { const c = canvas.getBoundingClientRect(), s = c.width / W; return [c.left + x * s, c.top + y * s]; }, [x, y]),
    chosen: () => p.evaluate(() => [...sel]),
    drag: async (dir, dx, dy) => { const a = (await h.handles()).find(a => a.p === dir), s = await h.scale(); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + dx * s, a.y + dy * s, {steps: 4}); await p.mouse.up(); },
    click: async (x, y, key) => { const [a, b] = await h.point(x, y); if (key) await p.keyboard.down(key); await p.mouse.click(a, b); if (key) await p.keyboard.up(key); },
  };
  await body(p, h); assert.deepEqual(errs, []);
});

test('resize handles: drawn on the canvas for the selection, hidden while presenting, never inside a row', () => {
  assert.match(tpl, /if\(sel\.size&&!present\(\)&&!\(drag&&drag\.mode==='band'\)\)sizers\(\)/);
  assert.match(tpl, /body\.present \.h\{display:none!important\}/);
  assert.doesNotMatch(tpl, /\.el \.h\{/, 'a row with overflow:hidden clipped its own handle');
});

for (const name of projects().filter(n => n !== 'embedded')) live(`resize handles (${name}): every kind of row shows eight a pointer can reach, at two window sizes`, async () => {
  for (const size of [{width: 1280, height: 800}, {width: 760, height: 520}]) await session(name, model(undefined, {master: [{id: 'foot', x: 60, y: 500, w: 300, role: 'Label', text: 'A master row'}]}), async (p, h) => {
    for (const k of [...NAMES.filter(n => n !== 'line').map(at), 'm:foot']) {
      await h.pick(k); const hs = await h.handles(), who = `${typeof k === 'number' ? NAMES[k] : k} at ${size.width}px`;
      assert.deepEqual(hs.map(a => a.p), ALL, who); assert.deepEqual(hs.filter(a => !a.hit).map(a => a.p), [], `${who}: out of reach`);
      for (const a of hs) assert.ok(Math.abs(a.size - 13) < 1, `${who}: ${a.size}px on screen`);
    }
    await h.pick(at('line')); assert.deepEqual(await h.handles(), [], 'a line keeps its two point handles');
    assert.equal(await p.evaluate(() => canvas.querySelectorAll('.h.pt').length), 2);
  }, size);
});

live('resize handles: each one moves its own edges and leaves the others where they were', async () => session('chromium', model([ROWS.box]), async (p, h) => {
  const start = {x: 100, y: 300, w: 200, h: 100}, want = {
    nw: {x: 80, y: 310, w: 220, h: 90}, n: {x: 100, y: 310, w: 200, h: 90}, ne: {x: 100, y: 310, w: 180, h: 90}, e: {x: 100, y: 300, w: 180, h: 100},
    se: {x: 100, y: 300, w: 180, h: 110}, s: {x: 100, y: 300, w: 200, h: 110}, sw: {x: 80, y: 300, w: 220, h: 110}, w: {x: 80, y: 300, w: 220, h: 100}};
  for (const dir of ALL) {
    await p.evaluate(b => { Object.assign(slide().els[0], b); save(); }, start); await h.pick(0); await h.drag(dir, -20, 10);
    const {x, y, w, h: hh} = await h.row(0); assert.deepEqual({x, y, w, h: hh}, want[dir], dir);
  }
  await h.drag('e', -900, 0); assert.equal((await h.row(0)).w, 20, 'a side stops at the smallest width, the far edge stays');
  await p.keyboard.press('Meta+z'); await p.keyboard.press('Control+z'); assert.ok((await h.row(0)).w > 20, 'one drag is one undo step');
}));

live('resize handles: rows that size themselves keep their own rules', async () => session('chromium', model(undefined, {master: [{id: 'foot', x: 60, y: 500, w: 300, role: 'Label', text: 'A master row'}]}), async (p, h) => {
  await h.pick(at('text')); await h.drag('se', 40, 30);
  let r = await h.row(at('text')); assert.deepEqual([r.w, r.h], [440, undefined], 'a corner of a text row changes its width, the height keeps fitting the words');
  await h.drag('s', 0, 30); r = await h.row(at('text')); assert.equal(r.h, 54, 'its bottom handle gives it a height');
  await h.pick(at('icon')); await h.drag('se', 16, 16); r = await h.row(at('icon')); assert.deepEqual([r.w, r.h], [40, 40], 'an icon');
  await h.pick(at('donut')); await h.drag('nw', -20, -20); r = await h.row(at('donut')); assert.deepEqual([r.x, r.y, r.w, r.h], [480, 280, 100, undefined], 'a ring stays round');
  await h.pick(at('logo')); await h.drag('se', 16, 8); r = await h.row(at('logo')); assert.deepEqual([r.h, r.col], [40, 80], 'a logo grows its slot');
  await h.pick(at('named')); await h.drag('s', 0, 8); r = await h.row(at('named')); assert.deepEqual([r.h, r.w], [40, undefined], 'a named logo');
  await h.pick(at('right')); await h.drag('w', -20, 0); r = await h.row(at('right')); assert.deepEqual([r.right, r.w, r.x], [60, 140, undefined], 'a right-anchored row keeps its anchor');
  await h.drag('e', -20, 0); r = await h.row(at('right')); assert.deepEqual([r.right, r.w, r.x], [80, 120, undefined]);
  await h.pick(at('chip')); const wide = await p.evaluate(k => Math.round(canvas.querySelector(`[data-n="${k}"]`).getBoundingClientRect().width / (canvas.getBoundingClientRect().width / W)), at('chip')); await h.drag('e', 30, 0);
  assert.equal((await h.row(at('chip'))).w, wide + 30, 'an auto-width chip starts from the width it shows');
  await h.pick('m:foot'); await h.drag('e', 20, 0);
  const fork = await p.evaluate(() => slide().els.at(-1)); assert.deepEqual([fork.override, fork.w], ['foot', 320], 'a master row changes on this slide only');
  assert.equal(await p.evaluate(() => deck.master[0].w), 300);
}));

live('resize handles: several rows share one set and scale together', async () => session('chromium', model([{x: 100, y: 100, w: 100, h: 50, bg: '#888'}, {x: 300, y: 250, w: 100, h: 50, bg: '#444'}, {x: 100, y: 200, w: 200, role: 'Body', text: 'words'}, {x: 100, y: 300, line: [400, 300], h: 3}]), async (p, h) => {
  await h.pick(0, 1, 2, 3); assert.deepEqual((await h.handles()).map(a => a.p), ALL);
  await h.drag('se', 300, 200);
  const els = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els.map(({x, y, w, h, line}) => ({x, y, w, h, line})))));
  assert.deepEqual(els[0], {x: 100, y: 100, w: 200, h: 100}); assert.deepEqual(els[1], {x: 500, y: 400, w: 200, h: 100});
  assert.deepEqual(els[2], {x: 100, y: 300, w: 400}, 'a text row takes the width and the place, its words keep their size');
  assert.deepEqual([els[3].x, els[3].y, els[3].line], [100, 500, [700, 500]], 'a line scales by its ends');
  await p.keyboard.press('Escape'); await h.click(150, 150); await h.click(550, 450, 'Shift');
  assert.deepEqual(await h.chosen(), [0, 1], 'a shift-click adds a row');
}));

live('selection: a second click on the same spot, or an alt-click, reaches the row underneath; a double-click still edits', async () => {
  const rows = [{x: 0, y: 0, w: 960, h: 540, bg: 'var(--box)'}, {x: 100, y: 100, w: 300, h: 100, bg: 'var(--card)'}, {x: 100, y: 100, w: 300, h: 100, role: 'Body', text: 'Words that cover the card'}];
  await session('chromium', model(rows), async (p, h) => {
    await h.click(250, 150); assert.deepEqual(await h.chosen(), [2]);
    await p.waitForTimeout(600); await h.click(250, 150); await p.waitForTimeout(400); assert.deepEqual(await h.chosen(), [1], 'the card under the words');
    await h.drag('se', 40, 20); let r = await h.row(1); assert.deepEqual([r.w, r.h], [340, 120], 'and it resizes by pointer alone');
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

live('resize handles: presenting, print, the sheet and the saved file carry none', async () => session('chromium', model([ROWS.box]), async (p, h) => {
  await h.pick(0); assert.equal((await h.handles()).length, 8);
  assert.equal(await p.evaluate(() => fileHtml().includes('class="h rz"')), false, 'the file');
  assert.equal(await p.evaluate(() => { dispatchEvent(new Event('beforeprint')); const n = document.querySelectorAll('#print .h').length; dispatchEvent(new Event('afterprint')); return n; }), 0, 'print');
  assert.equal(await p.evaluate(() => { sheetOpen(); const n = document.querySelectorAll('#grid .h').length; sheetClose(); return n; }), 0, 'the sheet');
  await h.pick(0); assert.equal(await p.evaluate(() => { document.body.classList.add('present'); render(); const n = canvas.querySelectorAll('.h').length; document.body.classList.remove('present'); render(); return n; }), 0, 'presenting');
}));

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
