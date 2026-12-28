// decklet editor — live proofs (Playwright, skipped when absent) for the human-edit loop:
// connector point nibs · arrows in the PDF · autosave that survives reload and a mid-edit reload · slide position by id ·
// a new version keeps the human's edits (migrate on load) · ⌘S writes the file (File System Access, mocked) · ⌘B
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {blockOf, putBlock} from '../lib/edits.mjs';
import {edits, describe} from '../bin/edits.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-editor-'));
const model = (extra = {}) => ({w: 960, h: 540, title: 'probe', ...extra, slides: extra.slides || [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'One'}, {x: 60, y: 200, w: 400, role: 'Body', text: 'body one'}, {x: 100, y: 300, line: [400, 300], arrow: 'end', h: 3}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two'}, {x: 100, y: 200, curve: [200, 100, 300, 400, 500, 200], arrow: 'end', h: 3}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Three'}]},
]});
const write = (name, html) => { const f = path.join(tmp, name); fs.writeFileSync(f, html); return f; };
const open = async (b, f, opts = {}) => { const p = await b.newPage({viewport: {width: 1280, height: 800}, ...opts}); const errs = []; p.on('pageerror', e => errs.push(String(e))); p.errs = errs; await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150); return p; };
const fresh = async (b, f) => { const p = await open(b, f); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(150); return p; };

live('the mini toolbar opens on a text edit inside a multi-row selection: the edited row wins over the selection', async () => {
  // a marquee or a run of ⌘-clicks leaves several rows selected (sel.size > 1), and placeTb bailed on any selection but one
  // row — so a double-click into one of them edited the text with no toolbar: no roles, no B/I/U, no colours.
  const m = model({slides: [{els: [
    {x: 60, y: 100, w: 300, h: 80, bg: 'var(--card)', bd: '1px solid var(--fg)'},
    {x: 76, y: 108, w: 268, role: 'Body', weight: 600, text: 'Title'},
    {x: 76, y: 140, w: 268, role: 'Label', text: 'sublabel'},
    {x: 60, y: 300, w: 300, role: 'Body', text: 'loose'}]}]});
  const b = await pw.chromium.launch(); const p = await fresh(b, write('multitb.html', create(m).html));
  await p.evaluate(() => { sel.clear(); [0, 1, 2].forEach(n => sel.add(n)); render(); });
  assert.equal(await p.evaluate(() => sel.size), 3, 'three rows held together by the human');
  assert.equal(await p.evaluate(() => tb.hidden), true, 'a bare multi-row selection shows no toolbar');
  await p.evaluate(() => edit(1));
  assert.equal(await p.evaluate(() => tb.hidden), false, 'editing one of them opens the toolbar');
  assert.equal(await p.evaluate(() => $('tb-roles').querySelector('.on').dataset.role), 'Body', 'the roles strip marks the edited row\'s role');
  await p.evaluate(() => { commitEdit(); sel.clear(); sel.add(3); render(); });
  assert.equal(await p.evaluate(() => tb.hidden), false, 'a single loose text row still shows it');
  assert.deepEqual(p.errs, []); await b.close();
});

live('the toolbar offers at most eight colours: roles first, then the text colours used most, never a chart fill', async () => {
  const hex = i => `#${(0x102030 + i * 0x010305).toString(16).padStart(6, '0')}`;
  const once = Array.from({length: 30}, (_, i) => ({x: 60, y: 300, w: 200, role: 'Body', color: hex(i), text: `once ${i}`}));
  const twice = [0, 1, 2].map(() => ({x: 60, y: 340, w: 200, role: 'Body', color: '#ff00aa', text: 'pink'}));
  const m = model({slides: [{els: [
    {x: 60, y: 80, w: 800, role: 'H1', text: 'Palette'},
    {x: 60, y: 200, w: 100, h: 20, bar: 1, color: '#00ff01'},
    {x: 60, y: 240, w: 400, role: 'Body', html: '<span style="background-color:#00ff02">marked</span>'},
    ...once, ...twice]}]});
  const b = await pw.chromium.launch(); try {
  const p = await fresh(b, write('swatches.html', create(m).html));
  await p.evaluate(() => { sel.clear(); sel.add(0); render(); });
  const shown = await p.evaluate(() => [...document.querySelectorAll('#tb-colors .sw')].map(s => s.dataset.color));
  const roleColours = await p.evaluate(() => [...new Set(Object.values(deck.styles.roles).map(r => r.color))]);
  assert.ok(shown.length <= 8, `at most eight swatches, got ${shown.length}`);
  assert.deepEqual(shown.slice(0, roleColours.length), roleColours, 'the role colours come first');
  assert.ok(shown.includes('#ff00aa'), 'the most used row colour stays');
  assert.ok(!shown.includes('#00ff01'), 'a bar fill is not a text colour');
  assert.ok(!shown.includes('#00ff02'), 'a run background is not a text colour');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('the swatches ask the browser once per colour, however many rows wear it', async () => {
  const m = model({slides: Array.from({length: 10}, () => ({els: Array.from({length: 40}, (_, i) => ({x: 60, y: 10 * i, w: 200, role: 'Body', text: 'row', color: ['#ff0000', '#0000ff', '#00aa55'][i % 3]}))}))});
  const b = await pw.chromium.launch(); try {
  const p = await fresh(b, write('swatch-speed.html', create(m).html));
  const asked = await p.evaluate(() => { const real = window.getComputedStyle; let n = 0; window.getComputedStyle = (...a) => { n++; return real(...a); }; const sup = CSS.supports; CSS.supports = (...a) => { n++; return sup.apply(CSS, a); }; const list = deckColors(); window.getComputedStyle = real; CSS.supports = sup; return [n, list.length]; });
  assert.ok(asked[0] <= 40 && asked[1] >= 4, `${asked[0]} questions for ${asked[1]} swatches on 400 rows`);
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('the swatches keep their places while you use them, and a master row recoloured on one slide keeps its colour in the row', async () => {
  const text = (id, color) => ({id, x: 60, y: 100, w: 300, role: 'Body', text: id, color});
  const m = {...model({slides: [{els: [text('a', '#ff0000'), text('b', '#ff0000'), text('c', '#0000ff'), text('d', '#0000ff'), text('e', undefined), text('f', undefined), {override: 'mark', color: '#00aa55'}]}]}), master: [{id: 'mark', x: 60, y: 500, w: 200, role: 'Label', text: 'Mark'}]};
  const b = await pw.chromium.launch(); try {
  const p = await fresh(b, write('swatch-places.html', create(m).html));
  const row = id => p.evaluate(id => { sel.clear(); sel.add(slide().els.findIndex(e => e.id === id)); render(); return [...document.querySelectorAll('#tb-colors .sw')].map(s => s.dataset.color); }, id);
  const before = await row('e'), at = before.indexOf('#0000ff'); assert.ok(at >= 0 && before.includes('#ff0000') && before.includes('#00aa55'), before.join(' '));
  for (const id of ['e', 'f']) { assert.deepEqual(await row(id), before); await p.locator('#tb-colors .sw').nth(at).click(); assert.equal(await p.evaluate(id => slide().els.find(e => e.id === id).color, id), '#0000ff', id); }
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
  assert.doesNotMatch(fs.readFileSync(new URL('../template.html', import.meta.url), 'utf8'), /\(\?<[!=]/, 'Safari before 16.4 cannot read a lookbehind, and one leaves the whole deck blank');
});
live('two role colours that look alike keep the first spelling, and a value that is no colour is never offered', async () => {
  const m = model({slides: [{els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Roles'}, {x: 60, y: 200, w: 400, role: 'Body', html: 'pick a <b>color: blue or red</b>'}]}]});
  const {deck} = create(m), roles = {...deck.styles.roles, Caption: {...deck.styles.roles.Caption, color: '#12345'}};
  const b = await pw.chromium.launch(); try {
  let p = await fresh(b, write('swatch-ink.html', create(m).html));
  const ink = await p.evaluate(() => getComputedStyle(document.querySelector('.el[data-n="0"]')).color); await p.close();
  roles.Stat = {...roles.Stat, color: ink};
  p = await fresh(b, write('swatch-alike.html', create({...m, styles: {...deck.styles, roles}}).html));
  await p.evaluate(() => { sel.clear(); sel.add(0); render(); });
  assert.deepEqual(await p.$$eval('#tb-colors .sw.on', s => s.map(x => x.dataset.color)), ['var(--fg)'], 'the heading marks the token it wears');
  const shown = await p.$$eval('#tb-colors .sw', s => s.map(x => x.dataset.color));
  assert.ok(!shown.some(c => [ink, '#12345', 'blue or red'].includes(c)), shown.join(' '));
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('an inline mark on a multi-line row keeps its line breaks: italic, a colour run, a reload, a deck already carrying html with a newline', async () => {
  // any mark moves a row from text to html, and the newline travels into html as a literal \n. text rows pre-wrap on a \n
  // and html rows did not, so the committed row collapsed onto one line. The fault sits on the shared text → html path.
  const two = 'The renderer\nis the editor.';
  const m = model({slides: [{els: [
    {x: 60, y: 60, w: 800, role: 'H1', text: two},
    {x: 60, y: 240, w: 800, role: 'H1', text: two},
    {x: 60, y: 420, w: 800, role: 'Body', html: 'The <i>renderer</i>\nis the editor.'}]}]}); // damaged by the defect before this fix
  const b = await pw.chromium.launch(); const p = await fresh(b, write('marklines.html', create(m).html));
  const lines = n => p.evaluate(n => { sel.clear(); render(); /* the selection nib would count as a line */ const r = document.createRange(); r.selectNodeContents(canvas.querySelector(`.el[data-n="${n}"]`)); return new Set([...r.getClientRects()].filter(c => c.height).map(c => Math.round(c.top))).size; }, n);
  const mark = (n, pick) => p.evaluate(([n, pick]) => {
    sel.clear(); sel.add(n); render(); edit(n);
    const t = canvas.querySelector(`.el[data-n="${n}"]`).firstChild, a = t.data.indexOf('renderer'), r = document.createRange();
    r.setStart(t, a); r.setEnd(t, a + 8); getSelection().removeAllRanges(); getSelection().addRange(r);
    tb.querySelector(pick).click(); commitEdit();
  }, [n, pick]);
  assert.deepEqual([await lines(0), await lines(1)], [2, 2], 'two lines before any mark');
  await mark(0, '[data-cmd="italic"]');
  await mark(1, '#tb-colors .sw');
  const rows = await p.evaluate(() => slide().els.slice(0, 2).map(e => [e.html, e.text]));
  assert.match(rows[0][0], /<i>renderer<\/i>/, 'italic landed as an html run'); assert.match(rows[1][0], /<span style="color:[^"]+">renderer<\/span>/, 'the colour run landed as an html run');
  assert.deepEqual([await lines(0), await lines(1), await lines(2)], [2, 2, 2], 'italic, a colour run and a stored html \\n each keep two lines');
  await p.reload(); await p.waitForTimeout(150);
  assert.deepEqual([await lines(0), await lines(1), await lines(2)], [2, 2, 2], 'two lines again after a reload from the saved state');
  assert.deepEqual(p.errs, []); await b.close();
});

live('a bound connector dragged without its anchors translates rigidly: the to:/from: ends become the human\'s', async () => {
  // dragging a line whose ends are bound to boxes that stay put used to leave both ends re-aimed at the boxes while the
  // shaft moved, skewing the stroke into a diagonal. The drag is a translation: shape and length are kept, the bindings drop.
  const m = model({slides: [{els: [
    {id: 'a', x: 60, y: 200, w: 160, h: 60, bg: 'var(--card)', bd: '1px solid var(--fg)'},
    {id: 'b', x: 500, y: 200, w: 160, h: 60, bg: 'var(--card)', bd: '1px solid var(--fg)'},
    {x: 220, y: 230, line: [500, 230], h: 3, arrow: 'end', from: 'a', to: 'b'}]}]});
  const b = await pw.chromium.launch(); const p = await fresh(b, write('bound.html', create(m).html));
  await p.evaluate(() => { sel.clear(); sel.add(2); render(); });
  const before = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  const box = async s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  const [x, y] = await box('.el[data-seg]'); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + 60, {steps: 4}); await p.mouse.up();
  const after = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  const scale = await p.evaluate(() => canvas.getBoundingClientRect().width / W);
  assert.equal(after.to, undefined); assert.equal(after.from, undefined);
  assert.ok(Math.abs(after.x - before.x) <= 1 && Math.abs(after.line[0] - before.line[0]) <= 1, `no horizontal drift: ${before.x},${before.line[0]} → ${after.x},${after.line[0]}`);
  assert.ok(Math.abs((after.y - before.y) - 60 / scale) <= 2 && Math.abs(after.line[1] - after.y) <= 1, `both ends travelled ${60 / scale}px and stayed level: ${after.y},${after.line[1]}`);
  // the rendered shaft is the model's: level, full length
  const seg = await p.evaluate(() => { const r = canvas.querySelector('.el[data-seg]').getBoundingClientRect(); return [r.width, r.height]; });
  assert.ok(seg[0] / scale > 260 && seg[1] / scale < 12, `rendered level and long: ${seg}`);
  // a selection that carries the anchor keeps the binding: box + line move together, the line still ends on the box
  await p.evaluate(() => { sel.clear(); sel.add(0); sel.add(1); sel.add(2); render(); });
  await p.evaluate(() => { slide().els[2].from = 'a'; slide().els[2].to = 'b'; render(); });
  const [x2, y2] = await box('.el[data-seg]'); await p.mouse.move(x2, y2); await p.mouse.down(); await p.mouse.move(x2 + 40, y2, {steps: 4}); await p.mouse.up();
  const kept = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  assert.deepEqual([kept.from, kept.to], ['a', 'b'], 'anchors in the same drag stay bound');
  assert.deepEqual(p.errs, []); await b.close();
});

live('connector nibs: point handles, never the corner nib; an endpoint drag moves one end; a body drag keeps the length', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('nib.html', create(model()).html));
  await p.evaluate(() => { sel.clear(); sel.add(2); render(); });
  assert.deepEqual(await p.evaluate(() => [canvas.querySelectorAll('.h.pt').length, canvas.querySelectorAll('.el .h').length, [...canvas.querySelectorAll('.h.pt')].map(h => h.dataset.pt)]), [2, 0, ['s', 'e']], 'a line: two point nibs on the canvas, no corner nib on the row');
  await p.evaluate(() => { i = 1; sel.clear(); sel.add(1); render(); });
  assert.deepEqual(await p.evaluate(() => [...canvas.querySelectorAll('.h.pt')].map(h => h.dataset.pt + (h.classList.contains('ctl') ? '*' : ''))), ['s', 'c1*', 'c2*', 'e'], 'a curve: endpoints + hollow control nibs');
  await p.evaluate(() => { i = 0; sel.clear(); sel.add(2); render(); });
  const box = async sel => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  let [x, y] = await box('.h.pt[data-pt="e"]');
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 40, y + 20, {steps: 4}); await p.mouse.up();
  const scale = await p.evaluate(() => canvas.getBoundingClientRect().width / W);
  const el = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  assert.deepEqual([el.x, el.y], [100, 300], 'the start did not move');
  assert.ok(Math.abs(el.line[0] - (400 + 40 / scale)) <= 2 && Math.abs(el.line[1] - (300 + 20 / scale)) <= 2, `the end followed the nib: ${el.line}`);
  // body drag: grab the shaft (its halo), translate — same length, same angle
  const before = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  const len = l => Math.hypot(l.line[0] - l.x, l.line[1] - l.y);
  [x, y] = await box('.el[data-seg]'); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 30, y + 30, {steps: 4}); await p.mouse.up();
  const after = await p.evaluate(() => JSON.parse(JSON.stringify(slide().els[2])));
  assert.notEqual(after.x, before.x, 'it moved'); assert.ok(Math.abs(len(after) - len(before)) < 1.5, `length kept: ${len(before)} → ${len(after)}`);
  assert.equal((await p.evaluate(() => log.filter(e => e.r === slide().els[2].id).length)), 2, 'two log entries: the end drag, the body drag');
  assert.deepEqual(p.errs, []); await b.close();
});

live('PDF: the arrow head and shaft survive the export (connectors are painted by the styled layer, not redrawn alone)', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('pdf.html', create(model()).html));
  const px = await p.evaluate(async () => {
    HTMLAnchorElement.prototype.click = () => {}; const cvs = []; const orig = CanvasRenderingContext2D.prototype.getImageData; // the Flate path reads pixels, so hook the read
    CanvasRenderingContext2D.prototype.getImageData = function (...a) { if (!cvs.includes(this.canvas)) cvs.push(this.canvas); return orig.apply(this, a); };
    await exportPdf();
    const g = cvs[0].getContext('2d'), at = (x, y) => [...orig.call(g, x * 3, y * 3, 1, 1).data].slice(0, 3); // 3× raster
    return {tip: at(394, 300), shaft: at(250, 300), bg: at(250, 330)}; // the shaft ends at 390.4; 394 is inside the head, short of its anti-aliased tip at 400
  });
  const accent = c => c[2] > 150 && c[2] > c[0] + 40; // #5B9CF6-ish: blue dominant
  assert.ok(accent(px.shaft), `shaft painted: ${px.shaft}`); assert.ok(accent(px.tip), `head painted at the tip: ${px.tip}`); assert.ok(!accent(px.bg), `air stays card-coloured: ${px.bg}`);
  await b.close();
});

live('autosave: an edit survives reload; a live text edit survives reload (committed on pagehide); localStorage refused → the IndexedDB tier, never red', async () => {
  const b = await pw.chromium.launch(); const f = write('as.html', create(model()).html); let p = await fresh(b, f);
  await p.evaluate(() => { snap(); slide().els[1].x = 123; save(); });
  await p.reload(); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => slide().els[1].x), 123, 'x persisted');
  assert.equal(await p.evaluate(() => log.length), 1); assert.equal(await p.evaluate(() => document.getElementById('autosave').dataset.state), 'local', 'amber: in this browser, not in the file');
  await p.evaluate(() => { sel.clear(); sel.add(0); render(); edit(0); }); await p.keyboard.type('Typed then reloaded');
  await p.reload(); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => slide().els[0].text), 'Typed then reloaded', 'the edit in flight was committed before the page went');
  await p.close();
  const ctx = await b.newContext(); await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', {get() { throw new Error('blocked'); }}); });
  p = await ctx.newPage(); await p.goto(pathToFileURL(f).href); await p.waitForFunction(() => document.getElementById('autosave').dataset.state !== 'busy');
  assert.deepEqual(await p.evaluate(() => [document.getElementById('autosave').dataset.state, TIER]), ['ok', 'idb'], 'localStorage blocked → the IndexedDB tier (0.9.0; test/autosave.test.mjs covers the red case)');
  await p.evaluate(() => { snap(); slide().els[1].x = 7; save(); nav(1); nav(-1); });
  assert.equal(await p.evaluate(() => slide().els[1].x), 7, 'edits hold');
  await b.close();
});

live('position: a fresh window opens on slide 1; reload keeps the slide; the slide is remembered by id, so it survives a renumbering', async () => {
  const b = await pw.chromium.launch(); const f = write('pos.html', create(model()).html); let p = await fresh(b, f);
  await p.evaluate(() => { nav(1); nav(1); }); assert.equal(await p.evaluate(() => i), 2);
  await p.reload(); await p.waitForTimeout(150); assert.equal(await p.evaluate(() => i), 2, 'reload keeps slide 3');
  const p2 = await open(b, f); assert.equal(await p2.evaluate(() => i), 0, 'a new window starts on slide 1'); await p2.close();
  const p3 = await b.newPage(); await p3.goto(pathToFileURL(f).href + '#2'); await p3.waitForTimeout(150); assert.equal(await p3.evaluate(() => i), 1, 'a deep link #2 still lands on slide 2'); await p3.close();
  // a new file version inserts a slide before the current one: the tab stays on the SAME slide (id), now index 3
  const id = await p.evaluate(() => slide().id);
  const m2 = model(); m2.slides.splice(0, 0, {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Zero'}]});
  fs.writeFileSync(f, create(m2, {from: f}).html);
  await p.reload(); await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => [i, slide().id, deck.slides.length]), [3, id, 4], 'same slide by id after the insert');
  await b.close();
});

live('new version: the browser replays its log onto the agent\'s file (human wins); the agent\'s other changes show; a stale copy never hides them', async () => {
  const b = await pw.chromium.launch(); const f = write('mig.html', create(model()).html); const p = await fresh(b, f);
  await p.evaluate(() => { snap(); slide().els[1].x = 321; slide().els[0].text = 'Mine'; save(); });
  const m2 = model(); m2.slides[0].els[1].w = 555; m2.slides[0].els[0].text = 'Agent retitled'; // agent: one untouched key, one conflict
  const v2 = create(m2, {from: f}); // the agent could not see the browser-only edits (no ⌘S yet): nothing to migrate on its side
  assert.equal(v2.migrate.applied, 0); fs.writeFileSync(f, v2.html);
  await p.reload(); await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => [slide().els[1].x, slide().els[1].w, slide().els[0].text, deck.rev === DECK.rev]), [321, 555, 'Mine', true], 'human x + text, agent w, on the new rev');
  assert.equal(await p.evaluate(() => log.filter(e => e.conflict).length), 1, 'the retitle conflict is on the entry');
  await p.reload(); await p.waitForTimeout(150);
  assert.deepEqual(await p.evaluate(() => [slide().els[1].x, slide().els[0].text]), [321, 'Mine'], 'idempotent on the next reload');
  await b.close();
});

live('⌘S writes the file: the first press links it (picker, mocked), the file carries DECK + LOG, later edits write back on their own; bin/edits reads it', async () => {
  const b = await pw.chromium.launch(); const f = write('fsa.html', create(model()).html);
  const ctx = await b.newContext(); await ctx.addInitScript(() => {
    window.__writes = []; let mod = 1; const h = {kind: 'file', name: 'fsa.html', queryPermission: async () => 'granted', requestPermission: async () => 'granted',
      getFile: async () => ({lastModified: mod, text: async () => window.__writes.at(-1) || document.documentElement.outerHTML}), // the changed-on-disk guard reads it
      createWritable: async () => ({write: async s => { window.__writes.push(s); }, close: async () => { mod++; }})};
    window.showSaveFilePicker = async () => h;
  });
  const p = await ctx.newPage(); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(150);
  await p.evaluate(() => { snap(); slide().els[1].x = 200; save(); });
  await p.keyboard.press('Meta+s'); await p.waitForTimeout(300);
  const html = await p.evaluate(() => window.__writes.at(-1));
  assert.ok(html && html.startsWith('<!DOCTYPE html>'), 'a full document was written');
  assert.equal(blockOf(html, 'DECK').slides[0].els[1].x, 200, 'DECK carries the edit');
  const log = blockOf(html, 'LOG'); assert.equal(log.length, 1); assert.ok(log[0].rev, 'the entry is stamped with the rev it lives in');
  assert.ok(!html.includes('/*VERSIONS*/'), 'no history block: that lives in weave since 0.9.0');
  assert.equal(await p.evaluate(() => document.getElementById('autosave').dataset.state), 'ok', 'green: the file has everything');
  await p.evaluate(() => { snap(); slide().els[1].y = 250; save(); }); await p.waitForTimeout(1100);
  assert.equal(blockOf(await p.evaluate(() => window.__writes.at(-1)), 'DECK').slides[0].els[1].y, 250, 'the next edit wrote back without ⌘S (after the 800 ms debounce)');
  const r = edits(html); assert.equal(r.log.length, 1); assert.match(describe(r.log[0]), /slide s1 row r2: x 60 → 200/);
  // a fresh open of the written file shows the edits with no browser storage at all
  const g = write('fsa-copy.html', html); const p2 = await b.newPage(); await p2.goto(pathToFileURL(g).href); await p2.waitForTimeout(150);
  assert.equal(await p2.evaluate(() => slide().els[1].x), 200);
  await b.close();
});

live('⌘B / ⌘I / ⌘U mark the selection while editing, and take the whole row when a text row is merely selected', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('marks.html', create(model()).html));
  await p.evaluate(() => { sel.clear(); sel.add(1); render(); });
  await p.keyboard.press('Meta+b'); await p.evaluate(() => nav(1));
  assert.match(await p.evaluate(() => deck.slides[0].els[1].html), /<b>body one<\/b>/, 'a selected row is bolded whole');
  await p.evaluate(() => { i = 0; sel.clear(); sel.add(0); render(); edit(0); });
  await p.keyboard.press('Meta+u'); await p.evaluate(() => nav(1));
  assert.match(await p.evaluate(() => deck.slides[0].els[0].html), /<u>One<\/u>/);
  await b.close();
});

// B on a row whose role is already bold (Title, 800) showed "on", changed nothing on screen, and saved
// <span style="font-weight: normal;">: the title came back regular. The button is disabled there, with a tip, and ⌘B is a no-op.
const boldDeck = () => model({slides: [{els: [{x: 60, y: 80, w: 800, role: 'Title', text: 'Big title'}, {x: 60, y: 300, w: 400, role: 'Body', text: 'body one'}]}]});
const editAll = (p, n) => p.evaluate(n => { i = 0; sel.clear(); sel.add(n); render(); edit(n); const t = canvas.querySelector(`[data-n="${n}"]`), r = document.createRange(); r.selectNodeContents(t); getSelection().removeAllRanges(); getSelection().addRange(r); placeTb(); }, n);
const B = p => p.evaluate(() => { const b = tb.querySelector('[data-cmd="bold"]'); return {disabled: b.disabled, on: b.classList.contains('on'), tip: b.title, label: b.getAttribute('aria-label')}; });
live('B on a row whose role is already bold is disabled with a tip, and a press leaves the model byte-identical', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('boldrole.html', create(boldDeck()).html)); try {
  const before = await p.evaluate(() => JSON.stringify(deck));
  await editAll(p, 0);
  const s = await B(p);
  assert.equal(s.disabled, true, 'B is disabled on a Title row'); assert.equal(s.on, false, 'and never shows "on"');
  assert.equal(s.tip, 'Bold · the role is already bold'); assert.equal(s.label, s.tip, 'the tip is the accessible name too');
  await p.evaluate(() => { const b = tb.querySelector('[data-cmd="bold"]'); b.disabled = false; b.click(); }); // the handler holds even if the button were live
  await p.evaluate(() => nav(1));
  assert.equal(await p.evaluate(() => JSON.stringify(deck)), before, 'the model is byte-identical');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('⌘B on a row whose role is already bold leaves the model byte-identical, editing or merely selected', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('boldrole-key.html', create(boldDeck()).html)); try {
  const before = await p.evaluate(() => JSON.stringify(deck));
  await editAll(p, 0); await p.keyboard.press('Meta+b'); await p.evaluate(() => nav(1));
  assert.equal(await p.evaluate(() => JSON.stringify(deck)), before, 'editing: unchanged');
  await p.evaluate(() => { i = 0; sel.clear(); sel.add(0); render(); }); await p.keyboard.press('Meta+b'); await p.evaluate(() => nav(1));
  assert.equal(await p.evaluate(() => JSON.stringify(deck)), before, 'selected: unchanged');
  // a style decides, not the role name: a deck that sets Body to 700 disables B on Body
  await p.evaluate(() => { deck.styles.roles.Body.weight = 700; i = 0; render(); });
  await editAll(p, 1); assert.equal((await B(p)).disabled, true, 'a Body row styled 700 is already bold');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('B on a regular-weight row still bolds and un-bolds', async () => {
  const b = await pw.chromium.launch(); const p = await fresh(b, write('boldbody.html', create(boldDeck()).html)); try {
  await editAll(p, 1);
  const s = await B(p); assert.equal(s.disabled, false, 'B is live on a Body row'); assert.equal(s.tip, 'Bold');
  await p.evaluate(() => tb.querySelector('[data-cmd="bold"]').click()); await p.evaluate(() => nav(1));
  assert.match(await p.evaluate(() => deck.slides[0].els[1].html), /<b>body one<\/b>/, 'bolded');
  await editAll(p, 1); assert.equal((await B(p)).on, true, 'B shows on over the bold run');
  await p.evaluate(() => tb.querySelector('[data-cmd="bold"]').click()); await p.evaluate(() => nav(1));
  assert.doesNotMatch(await p.evaluate(() => deck.slides[0].els[1].html || deck.slides[0].els[1].text), /<b>|font-weight/, 'un-bolded');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});

// L1.1 — the contact sheet keeps its scroll: every sheet action rebuilt the grid from innerHTML='', so #sheet's scroll
// height collapsed for that frame and the viewport snapped to the top. #sheet (position:fixed; overflow:auto) is the
// scroller, not the window. Both engines: the clamp-on-collapse is per engine.
const sheetDeck = () => model({slides: Array.from({length: 40}, (_, n) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Slide ' + (n + 1)}]}))});
const pick = (p, n) => p.evaluate(n => grid.children[n].dispatchEvent(new MouseEvent('mousedown', {bubbles: true})), n);
for (const bn of ['chromium', 'webkit']) live(`the contact sheet keeps its scroll through a duplicate, and pulls an off-screen new cell into view (${bn})`, async () => {
  const b = await pw[bn].launch(); try { const p = await fresh(b, write(`sheetscroll-${bn}.html`, create(sheetDeck()).html));
  await p.keyboard.press('c'); assert.equal(await p.evaluate(() => sheet.hidden), false, 'C opens the sheet');
  const cellH = await p.evaluate(() => grid.children[3].getBoundingClientRect().top - grid.children[0].getBoundingClientRect().top);
  await p.evaluate(() => { sheet.scrollTop = 1500; });
  const before = await p.evaluate(() => sheet.scrollTop);
  assert.ok(before >= 1000, `the sheet scrolled (${before})`);
  await pick(p, 20); await p.evaluate(() => $('dup').click()); await p.waitForTimeout(60);
  assert.equal(await p.evaluate(() => deck.slides.length), 41, 'duplicate added a slide');
  const after = await p.evaluate(() => sheet.scrollTop);
  assert.ok(Math.abs(after - before) <= cellH, `scrollTop stays put: ${before} → ${after} (one cell row is ${cellH})`);
  // the acted-on cell off screen: duplicating slide 1 from row 7 brings the new cell 2 into the viewport, and no further
  await pick(p, 0); await p.evaluate(() => $('dup').click()); await p.waitForTimeout(60);
  const r = await p.evaluate(() => { const r = grid.children[1].getBoundingClientRect(); return {top: r.top, bottom: r.bottom, sel: grid.children[1].classList.contains('sel'), top0: sheet.scrollTop}; });
  assert.ok(r.top >= 0 && r.bottom <= 800, `the new cell is in view (${r.top}..${r.bottom})`);
  assert.ok(r.sel, 'the new cell is the selection');
  assert.ok(r.top0 <= cellH, `scrolled just far enough (${r.top0})`);
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});

// L1.2 — the sheet patches cells in place: an action rebuilds only the slides it touched; the other cells keep their DOM
// node (and thumbnail) and FLIP to where they now sit. Counters and labels are renumbered on every cell.
for (const bn of ['chromium', 'webkit']) live(`the contact sheet keeps the untouched cells' DOM nodes through a duplicate and a delete (${bn})`, async () => {
  const b = await pw[bn].launch(); try { const p = await fresh(b, write(`sheetpatch-${bn}.html`, create(sheetDeck()).html));
  await p.keyboard.press('c'); await p.evaluate(() => { window.__cells = [...grid.children]; });
  await pick(p, 20); await p.evaluate(() => $('dup').click()); await p.waitForTimeout(60);
  const d = await p.evaluate(() => {
    const now = [...grid.children], same = now.map((c, n) => n <= 20 ? c === __cells[n] : n === 21 ? !__cells.includes(c) : c === __cells[n - 1]);
    return {n: now.length, same, num: now[30].querySelector('.num').textContent, label: now[30].querySelector('.n').textContent, sel: now.map(c => c.classList.contains('sel'))};
  });
  assert.equal(d.n, 41);
  assert.ok(d.same.every(Boolean), `every cell but the new one is the node it was: ${d.same.map((s, n) => s ? '' : n).filter(x => x !== '').join(',')} differ`);
  assert.equal(d.num, '31 / 41', 'the counter is renumbered on a kept cell'); assert.equal(d.label, '31');
  assert.deepEqual(d.sel.map((s, n) => s ? n : -1).filter(n => n >= 0), [21], 'the copy is the selection');
  await p.evaluate(() => { window.__cells = [...grid.children]; }); await pick(p, 5); await p.keyboard.press('Backspace'); await p.waitForTimeout(60);
  const e = await p.evaluate(() => {
    const now = [...grid.children];
    return {n: now.length, same: now.every((c, n) => c === __cells[n < 5 ? n : n + 1]), num: now[5].querySelector('.num').textContent, label: now[5].querySelector('.n').textContent, sel: now.findIndex(c => c.classList.contains('sel'))};
  });
  assert.equal(e.n, 40); assert.ok(e.same, 'after a delete every remaining cell is the node it was');
  assert.equal(e.num, '6 / 40'); assert.equal(e.label, '6'); assert.equal(e.sel, 5, 'the slide after the deleted one is selected');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});

// ROADMAP L2 — the in-file rasteriser (every engine takes it; see test/pdf.test.mjs) used to run 89 serial foreignObject renders with
// nothing on screen but an aria-busy attribute that no CSS reads: the page looked frozen. The ⤓ button now counts pages
// and paints a hairline bar, and the loop yields after each page so the frame lands.
const still = html => html.replace(/ class="(?:animate)?"/g, '');
live('⤓ in WebKit: the button counts `n / N` with a bar while exporting, reaches `12 / 12` before the blob exists, and comes back whole', async () => {
  const twelve = model({slides: Array.from({length: 12}, (_, i) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Slide ' + (i + 1)}, {x: 100, y: 300, line: [400, 300], arrow: 'end', h: 3}]}))});
  const b = await pw.webkit.launch(); try { const p = await fresh(b, write('progress.html', create(twelve).html));
  const before = await p.evaluate(() => ({html: pdf.innerHTML, busy: pdf.hasAttribute('aria-busy')}));
  const seen = await p.evaluate(async () => {
    const texts = [], bars = []; let blobAt = -1;
    new MutationObserver(() => { const t = pdf.textContent.trim(); if (t && t !== texts.at(-1)) { texts.push(t); bars.push(getComputedStyle(pdf, '::after').width); } }).observe(pdf, {childList: true, subtree: true, characterData: true, attributes: true});
    URL.createObjectURL = () => { blobAt = texts.length; return 'blob:x'; }; HTMLAnchorElement.prototype.click = () => {};
    pdf.click(); // the real door, not a direct exportPdf() call
    while (!pdf.hasAttribute('aria-busy')) await new Promise(r => setTimeout(r, 5));
    while (pdf.hasAttribute('aria-busy')) await new Promise(r => setTimeout(r, 5));
    await new Promise(r => setTimeout(r, 50));
    return {texts, bars, blobAt, html: pdf.innerHTML, busy: pdf.hasAttribute('aria-busy'), scale: [pdfScale(12), pdfScale(40), pdfScale(41), pdfScale(89)]};
  });
  assert.ok(seen.texts.includes('12 / 12'), `the counter reached 12 / 12: ${seen.texts.join(' · ')}`);
  assert.ok(seen.texts.indexOf('12 / 12') < seen.blobAt, `12 / 12 painted before the blob existed (blob at ${seen.blobAt}, 12/12 at ${seen.texts.indexOf('12 / 12')})`);
  assert.ok(seen.texts.length >= 12, `one tick per page: ${seen.texts.length}`);
  const widths = seen.bars.map(parseFloat); assert.ok(widths.at(-1) > widths[0], `the bar grew: ${seen.bars[0]} → ${seen.bars.at(-1)}`);
  assert.equal(still(seen.html), still(before.html), 'the icon is back after the export');
  assert.equal(seen.busy, false, 'aria-busy cleared');
  assert.deepEqual(seen.scale, [3, 3, 2, 2], 'raster scale: 3× to 40 slides, 2× above (L2.2)');
  assert.deepEqual(p.errs, []); } finally { await b.close(); }
});
live('⤓ in WebKit: a page that throws restores the button and falls through to print()', async () => {
  const b = await pw.webkit.launch(); try { const p = await fresh(b, write('progress-err.html', create(model()).html));
  const r = await p.evaluate(async () => {
    const html = pdf.innerHTML; let printed = 0; window.print = () => { printed++; };
    const g = CanvasRenderingContext2D.prototype.getImageData; CanvasRenderingContext2D.prototype.getImageData = () => { throw new DOMException('tainted', 'SecurityError'); };
    pdf.click(); while (!pdf.hasAttribute('aria-busy')) await new Promise(r => setTimeout(r, 5)); while (pdf.hasAttribute('aria-busy')) await new Promise(r => setTimeout(r, 5)); await new Promise(r => setTimeout(r, 50));
    CanvasRenderingContext2D.prototype.getImageData = g;
    return {html, after: pdf.innerHTML, busy: pdf.hasAttribute('aria-busy'), printed, p: pdf.style.getPropertyValue('--p')};
  });
  assert.equal(still(r.after), still(r.html), 'icon restored after the failure'); assert.equal(r.busy, false); assert.equal(r.printed, 1, 'print() is the fallback'); assert.equal(r.p, '', 'no stale bar');
  } finally { await b.close(); }
});

// Issue #79: ⌘C / ⌘V did nothing on a canvas selection; the only clipboard was the contact sheet's, and it held slides.
// ⌘C copies the selected rows, ⌘V pastes them onto the current slide and the copies become the selection: 16px down and
// right on the slide they came from, where they sat on any other slide. Pasted rows get fresh ids; a connector keeps its
// ends only on rows copied with it (a routed connector without both of its rows stays behind); a master row copies as the
// row you see, never as an override of a master the target slide may hide. ⌘Z takes a paste back. Text being edited keeps
// the browser's own copy and paste.
const clipModel = () => ({w: 960, h: 540, title: 'clip', master: [{id: 'foot', x: 60, y: 480, w: 300, role: 'Label', text: 'Footer'}], slides: [
  {els: [{id: 'a', x: 100, y: 100, w: 200, h: 80, bg: 'var(--card)'}, {id: 'b', x: 500, y: 100, w: 200, h: 80, bg: 'var(--card)'}, {from: 'a', to: 'b', style: 'arrow'}, {x: 100, y: 300, w: 400, role: 'Body', text: 'alpha'}]},
  {hide: ['foot'], els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two'}]},
]});
for (const bn of ['chromium', 'webkit']) live(`⌘C ⌘V copy and paste the canvas selection, on this slide and across slides, and ⌘Z undoes it (${bn})`, {timeout: 90000}, async () => {
  const b = await pw[bn].launch(); try {
    const p = await fresh(b, write(`clip-${bn}.html`, create(clipModel()).html));
    const els = () => p.evaluate(() => slide().els.map(e => ({id: e.id, x: e.x, y: e.y, from: e.from, to: e.to, text: e.text, override: e.override, slot: e.slot})));
    const pick = ks => p.evaluate(ks => { sel.clear(); ks.forEach(k => sel.add(k)); render(); }, ks);
    const key = k => p.keyboard.press('ControlOrMeta+' + k);
    await pick([0, 1, 2]); await key('c');
    assert.equal((await els()).length, 4, '⌘C changes nothing on the slide');
    await key('v'); let e = await els();
    assert.equal(e.length, 7, 'three rows pasted');
    assert.deepEqual(await p.evaluate(() => [...sel]), [4, 5, 6], 'the copies become the selection');
    assert.deepEqual([e[4].x, e[4].y, e[5].x, e[5].y], [116, 116, 516, 116], '16px down and right on the slide they came from');
    assert.equal(new Set(e.map(r => r.id)).size, 7, 'every pasted row has an id of its own');
    assert.deepEqual([e[6].from, e[6].to], [e[4].id, e[5].id], 'the connector joins the copies, never the originals');
    await key('z'); assert.equal((await els()).length, 4, '⌘Z takes the paste back');
    await pick([1, 2]); await key('c'); await key('v'); e = await els();
    assert.deepEqual(e.slice(4).map(r => [r.x, r.y, r.from, r.to]), [[516, 116, undefined, undefined]], 'a routed connector without both of its rows stays behind');
    await key('z');
    await pick([3, 'm:foot']); await key('c');
    await p.keyboard.press('Escape'); await p.keyboard.press('ArrowRight'); assert.equal(await p.evaluate(() => i), 1);
    await key('v'); e = await els();
    assert.deepEqual(e.slice(1).map(r => [r.text, r.x, r.y, r.override, r.slot]), [['Footer', 60, 480, undefined, undefined], ['alpha', 100, 300, undefined, undefined]], 'pasted where they sat; the master row as the row you saw, under the slide rows');
    assert.ok(!e.some(r => r.id === 'foot'), 'no row takes the master id');
    assert.deepEqual(await p.evaluate(() => ({hide: slide().hide, sel: [...sel]})), {hide: ['foot'], sel: [1, 2]}, 'the slide still hides its master; the copies are the selection');
    await p.evaluate(() => edit(0)); await key('v'); await p.keyboard.press('Escape');
    assert.equal((await els()).length, 3, 'while text is being edited ⌘V is the browser\'s own paste');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});
