// K17 — the slide foot is ONE line. A reading slide used to stack three text strata in its lower third: a muted note, a
// source line under it, then the footer with the page counter. Now the `source` slot joins the footer's baseline on the left,
// the legend sits on the same line just left of the deck name, the counter keeps its corner, and a note is a caption beside
// the visual it explains (or the layout drops it). validate warns on any other text row that starts in the foot band: below
// the content area's bottom edge (FOOT.y) and above the footer.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {validate} from '../bin/validate.mjs';
import {LIBRARY, DENSE, FOOT, NEUTRAL_LH} from '../lib/layouts.mjs';
import {TEMPLATE} from '../lib/templates.mjs';
import {renew} from '../lib/update/engine.mjs';
import {newModel} from '../bin/new.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-foot-'));

const RIGHT = {id: 'foot', footer: 1, right: 60, y: 506, w: 'auto', role: 'Label', nowrap: 1, text: 'Landscape · Sep 2026'};
const LEFT = {id: 'foot', footer: 1, x: 60, y: 506, w: 340, role: 'Label', text: 'Landscape · Sep 2026'};
const chart = (extra = []) => ({layout: 'chart', els: [{slot: 'supertitle', text: 'Market'}, {slot: 'title', text: 'Tickets climb through the week'},
  {slot: 'subtitle', text: 'Desk count, Monday to Thursday.'}, {slot: 'chart', bg: 'var(--box)'}, {slot: 'takeaway', text: 'Thursday carries half again what Monday does.'},
  {slot: 'source', text: 'Source · desk log, one week'}, {slot: 'legend', foot: 'right', text: '● tickets'}, ...extra]});
const deck = (foot, slides) => ({w: 960, h: 540, title: 'foot', styles: {margin: 60}, density: 'reading', master: [foot], slides});

test('footer: decklet seats only the page count; a source joins the line when it is bound, a legend only when its row says so', () => {
  assert.equal(DENSE.source.foot, 'left', 'the source joins the footer line on the left');
  assert.deepEqual(DENSE.legend, {role: 'Label', w: 'auto', nowrap: 1}, 'the legend has a look and no seat');
  assert.equal(DENSE.note, null, 'no generic note position: a layout names a caption seat beside its visual, or drops the note');
  assert.equal(typeof FOOT.y, 'number');
  for (const [name, lay] of Object.entries(LIBRARY)) {
    const n = lay.slots.note; if (!n) continue;
    assert.ok(n.y + 2 * NEUTRAL_LH.Body <= FOOT.y, `${name}.note: two lines end by ${FOOT.y}, inside the content area (ends ${n.y + 2 * NEUTRAL_LH.Body})`);
  }
  for (const n of ['content', 'two-cols', 'two-cols-header', 'comparison', 'kpi-grid', 'kpi-grid-4', 'stat']) assert.equal(LIBRARY[n].slots.note, undefined, `${n}: no visual to caption, the note is dropped`);
});

test('K17: validate warns on a text row between the content area and the footer; the seated source does not', () => {
  const clean = validate(create(deck(RIGHT, [chart()])).deck);
  assert.deepEqual(clean.errors, []);
  assert.deepEqual(clean.warnings.filter(w => /foot band/.test(w)), [], clean.warnings.join(' | '));
  const stray = validate(create(deck(RIGHT, [chart([{x: 60, y: 480, w: 400, role: 'Caption', text: 'a stray line above the footer'}])])).deck);
  assert.ok(stray.warnings.some(w => /slides\[0\]\.els\[7\].*foot band/.test(w)), stray.warnings.join(' | '));
  // a row with its own y opts out of the seat, and is judged like any other row
  const own = chart(); own.els = own.els.map(r => r.slot === 'source' ? {...r, y: 476} : r);
  const pinned = validate(create(deck(RIGHT, [own])).deck);
  assert.ok(pinned.warnings.some(w => /foot band/.test(w) && /desk log/.test(w)), pinned.warnings.join(' | '));
});

const legendless = (more = {}) => ({...chart(), els: chart().els.map(r => { if (r.slot !== 'legend') return r; const {foot, ...rest} = r; return {...rest, ...more}; })});
test('footer: a legend with no place is an error that names both choices, and either one is accepted', () => {
  const said = more => { const v = validate(create(deck(RIGHT, [legendless(more)])).deck); return [...v.errors, ...v.warnings].filter(m => /legend/.test(m)); };
  const [m, ...rest] = said({}); assert.deepEqual(rest, []); assert.match(m, /slides\[0\]\.els\[6\]: .*x and y.*foot: 'right'/);
  const bare = {...deck(RIGHT, [legendless({foot: 'right'})]), master: [], counter: 0}; assert.equal(validate(create(bare).deck).errors.filter(m => /legend/.test(m)).length, 1, 'with no footer and no page count there is no line to join');
  assert.equal(said({foot: 'right', y: 126}).length, 1, 'a y of its own takes the row off the line, so it needs an x too'); assert.equal(said({foot: 'right', text: undefined, svg: '<svg viewBox="0 0 9 9"></svg>', w: 9, h: 9}).length, 1, 'only words join the line');
  assert.deepEqual(said({x: 700, y: 126}), []); assert.deepEqual(said({right: 60, y: 126}), []); assert.deepEqual(said({foot: 'right'}), []);
});

test('footer: a deck built before this keeps its legend on the footer line when the Update button renews it', () => {
  const before = {...DENSE.legend, right: 168, y: 500, foot: 'right'}, m = deck(RIGHT, [legendless()]);
  const old = create({...m, layouts: {chart: {...LIBRARY.chart.slots, legend: before}}}).html, now = renew(old), read = h => JSON.parse(h.match(/\/\*DECK\*\/([\s\S]*?)\/\*\/DECK\*\//)[1]);
  assert.deepEqual(read(now).layouts.chart.legend, before); assert.deepEqual(read(now), read(old));
  assert.deepEqual(validate(read(now)).errors, [], 'and it is still a valid deck');
});

test('K17: a note bound where the layout dropped it names the fix', () => {
  const v = validate(create(deck(RIGHT, [{layout: 'content', els: [{slot: 'title', text: 'A title'}, {slot: 'note', text: 'A floating note'}]}])).deck);
  assert.ok(v.errors.some(m => /note/.test(m) && /caption/.test(m)), v.errors.join(' | '));
});

// per slide: the baseline (first line) of the source, the legend, the footer and the counter, in canvas px
const measure = async (b, m, name) => {
  const f = path.join(tmp, name); fs.writeFileSync(f, create(m).html);
  const p = await b.newPage({viewport: {width: 1100, height: 700}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
  await p.addStyleTag({content: '#canvas{transform:none!important;border:0!important;position:absolute!important;left:0;top:0}'});
  const out = [];
  for (let k = 0; k < m.slides.length; k++) {
    await p.evaluate(k => { i = k; sel.clear(); render(); }, k); await p.waitForTimeout(60);
    out.push(await p.evaluate(() => {
      const cv = canvas.getBoundingClientRect();
      const base = e => { if (!e) return null; const s = document.createElement('i'); s.style.cssText = 'display:inline-block;width:0;height:0'; e.insertBefore(s, e.firstChild); const y = s.getBoundingClientRect().top - cv.top; s.remove(); return +y.toFixed(1); };
      const box = e => e && (r => ({left: +(r.left - cv.left).toFixed(1), right: +(r.right - cv.left).toFixed(1)}))(e.getBoundingClientRect());
      const row = slot => { const k = deck.slides[i].els.findIndex(r => r.slot === slot); return k < 0 ? null : canvas.querySelector(`[data-n="${k}"]`); };
      const f = canvas.querySelector('[data-footer]'), c = canvas.querySelector('.num'), s = row('source'), l = row('legend');
      return {source: base(s), legend: base(l), footer: base(f), num: base(c), sBox: box(s), lBox: box(l), fBox: box(f), nBox: box(c)};
    }));
  }
  await p.close(); return out;
};

live('K17: source, legend, deck name and page number share one baseline — right- and left-anchored footers, Chromium and WebKit', async () => {
  for (const eng of ['chromium', 'webkit']) {
    const b = await pw[eng].launch();
    for (const [label, foot] of [['right', RIGHT], ['left', LEFT]]) {
      const [s] = await measure(b, deck(foot, [chart(), {els: [{x: 60, y: 60, w: 840, role: 'H1', text: 'no source here'}]}]), `${label}-${eng}.html`);
      const at = `${eng}/${label}`;
      assert.ok(Math.abs(s.source - s.num) <= 0.5, `${at}: source baseline ${s.source} vs page number ${s.num}`);
      assert.ok(Math.abs(s.legend - s.num) <= 0.5, `${at}: legend baseline ${s.legend} vs page number ${s.num}`);
      assert.ok(Math.abs(s.footer - s.num) <= 0.5, `${at}: deck name baseline ${s.footer} vs page number ${s.num}`);
      assert.equal(Math.round(s.sBox.left), 60, at + ': the source starts on the left margin');
      assert.equal(Math.round(s.nBox.right), 900, at + ': the counter keeps its corner');
      assert.ok(s.sBox.right < s.lBox.left && s.lBox.right < s.fBox.left, `${at}: source · legend · deck name, left to right (${JSON.stringify(s)})`);
    }
    await b.close();
  }
});

// K26: a long source and the legend share the one-line foot; validate estimates both widths and warns with the px overlap
// (only verify used to catch it). The generic text-overlap gate stays quiet on that pair: one warning, the one that names the fix.
const footSlide = (source, legend = '● quoting  ● DFM  ● CAD platforms') => chart().els.map(r => r.slot === 'source' ? {...r, text: source} : r.slot === 'legend' ? {...r, text: legend} : r);
const collide = v => v.warnings.filter(w => /source.*legend.*foot line/.test(w));
test('K26: validate warns when a long source collides with the legend on the foot line, naming the px overlap', () => {
  const long = 'Source · company filings, analyst reports, vendor documentation, pricing pages, press and customer interviews';
  for (const foot of [RIGHT, LEFT]) {
    const v = validate(create(deck(foot, [{...chart(), els: footSlide(long)}])).deck);
    assert.equal(collide(v).length, 1, `${foot.x == null ? 'right' : 'left'} footer: ` + v.warnings.join(' | '));
    assert.match(collide(v)[0], /^slides\[0\]: .*~\d+px/);
    assert.ok(!v.warnings.some(w => /text rows may not overlap/.test(w) && /Source ·/.test(w) && /● quoting/.test(w)), 'one warning for the pair, not two');
  }
  const short = validate(create(deck(RIGHT, [{...chart(), els: footSlide('Source · desk log, one week')}])).deck);
  assert.deepEqual(collide(short), [], short.warnings.join(' | '));
  const noLegend = validate(create(deck(RIGHT, [{...chart(), els: footSlide(long).filter(r => r.slot !== 'legend')}])).deck);
  assert.deepEqual(collide(noLegend), []);
});

test('footer: a filled template writes no source line of its own; its sample source shows only on the bare sample', () => {
  const {els: raw} = TEMPLATE['area-bubbles'], sample = raw.find(r => r.slot === 'source').text, data = [3, 2, 1].map((value, k) => ({label: 'Part ' + k, value}));
  const shown = fill => create({w: 960, h: 540, density: 'reading', slides: [{template: 'area-bubbles', ...(fill && {fill})}]}).deck.slides[0].els.filter(r => r.slot === 'source').map(r => r.text);
  const words = {t1: 'Cost', t2: 'Three parts of the cost', t3: 'Most of it is one part.', t4: 'The first part is half.', data};
  assert.deepEqual(shown(null), [sample]); assert.deepEqual(shown(words), []); assert.deepEqual(shown({...words, t5: 'Source · cost ledger, 2026'}), ['Source · cost ledger, 2026']);
});

test('footer: a sample source that is a plain line, not a slot, is not printed for the author either', () => {
  const t = TEMPLATE['density-reading'], n = t.els.filter(r => r.text != null).findIndex(r => /^Source/.test(r.text)) + 1; assert.ok(n > 0);
  const made = fill => create({w: 960, h: 540, density: 'reading', slides: [{template: 'density-reading', fill: {t1: 'Yard', t2: 'Most boats leave in April.', ...fill}}]}).deck.slides[0].els.map(r => r.text).filter(x => /^Source/.test(x));
  const label = create({w: 960, h: 540, density: 'reading', slides: [{template: 'area-bubbles', fill: {t1: 'A', t2: 'B', data: [{label: 'Source: direct', value: 3}, {label: 'Partners', value: 2}, {label: 'Web', value: 1}]}}]}).deck.slides[0].els.map(r => r.text);
  assert.ok(label.includes('Source: direct'), 'a label the author wrote stays, whatever it says');
  assert.deepEqual(made({}), []); assert.deepEqual(made({['t' + n]: 'Source · yard log'}), ['Source · yard log']);
});

live('footer: a row on the footer line moves from where it stands', async () => {
  const b = await pw.chromium.launch();
  try {
    for (const [slot, more] of [['source', {}], ['legend', {}], ['legend', {right: 60}]]) {
      const f = path.join(tmp, `move-${slot}.html`); fs.writeFileSync(f, create(deck(RIGHT, [{...chart(), els: chart().els.map(r => r.slot === slot ? {...r, ...more} : r)}])).html);
      const p = await b.newPage({viewport: {width: 1100, height: 700}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
      const n = chart().els.findIndex(r => r.slot === slot), at = () => p.evaluate(n => { const c = canvas.getBoundingClientRect(), z = c.width / W, r = canvas.querySelector(`[data-n="${n}"]`).getBoundingClientRect(); return [(r.left - c.left) / z, (r.top - c.top) / z]; }, n);
      const was = await at(); await p.evaluate(n => { sel.clear(); sel.add(n); render(); nudgeSel('ArrowUp', 10); nudgeSel('ArrowLeft', 10); }, n); const now = await at();
      assert.ok(Math.abs(now[0] - was[0] + 10) <= 1.5 && Math.abs(now[1] - was[1] + 10) <= 1.5, `${slot}: ${was.map(Math.round)} went to ${now.map(Math.round)}`); await p.close();
    }
  } finally { await b.close(); }
});

live('footer: the copy of slide 1 for readers without script keeps the author\'s words on the footer line', async () => {
  const f = path.join(tmp, 'no-script.html'); fs.writeFileSync(f, create(deck(RIGHT, [chart()])).html);
  const b = await pw.chromium.launch(); try {
    const p = await (await b.newContext({viewport: {width: 1100, height: 700}, javaScriptEnabled: false})).newPage(); await p.goto(pathToFileURL(f).href);
    const box = await p.locator('.still').boundingBox(), l = await p.locator('.still .el', {hasText: '● tickets'}).boundingBox(), foot = await p.locator('.still .el', {hasText: 'Landscape'}).boundingBox();
    assert.ok(Math.abs(l.y - foot.y) < 14 && l.x + l.width <= foot.x + 1 && l.x > box.x + box.width / 3, JSON.stringify({l, foot}));
  } finally { await b.close(); }
});

live('footer: the starter shows the page count and nothing else on the footer line, on every slide', async () => {
  const b = await pw.chromium.launch();
  try {
    for (const density of ['reading', 'speaker']) {
      const f = path.join(tmp, `starter-${density}.html`); fs.writeFileSync(f, create(newModel({slides: 12, density})).html);
      const p = await b.newPage({viewport: {width: 1100, height: 700}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
      const low = await p.evaluate(() => deck.slides.map((s, k) => { i = k; render(); const c = canvas.getBoundingClientRect(), z = c.width / W, n = canvas.querySelector('.num');
        return [n ? n.textContent.trim() : '', [...canvas.querySelectorAll('.el')].filter(d => (d.getBoundingClientRect().top - c.top) / z > 480 && d.textContent.replace(n && d.contains(n) ? n.textContent : '', '').trim()).map(d => d.textContent)]; }));
      low.forEach(([n, more], k) => { assert.ok(n === `${k + 1} / 12` || !n, `${density} slide ${k + 1}: ${n}`); assert.deepEqual(more, [], `${density} slide ${k + 1}`); });
      assert.ok(low.filter(([n]) => n).length >= 10); await p.close();
    }
  } finally { await b.close(); }
});

live('a legend with no source line stays on the slide beside a footer on the left or on the right (harness#1136)', async () => {
  const b = await pw.chromium.launch();
  try {
    for (const [name, foot] of [['right', RIGHT], ['left', LEFT]]) {
      const f = path.join(tmp, `legend-${name}.html`); fs.writeFileSync(f, create(deck(foot, [{...chart(), els: chart().els.filter(r => r.slot !== 'source')}])).html);
      const p = await b.newPage({viewport: {width: 1100, height: 700}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(200);
      const at = await p.evaluate(() => { const c = canvas.getBoundingClientRect(), k = c.width / W, box = d => { const r = d.getBoundingClientRect(); return [(r.left - c.left) / k, (r.right - c.left) / k].map(Math.round); }; return {legend: box(canvas.querySelector('[data-foot]')), name: box(canvas.querySelector('[data-footer]')), num: box(canvas.querySelector('.num'))}; });
      assert.ok(at.legend[0] >= 60 && at.legend[1] < at.name[0] && at.num[1] <= 901, `${name}: ${JSON.stringify(at)}`); await p.close();
    }
  } finally { await b.close(); }
});

live('the foot line stands in the same place on the canvas, in the contact sheet, on the printed page, in the viewer and in the PDF button\'s picture (harness#1136)', async () => {
  const b = await pw.chromium.launch();
  try {
    for (const [name, foot] of [['right', RIGHT], ['left', LEFT]]) {
      const at = {};
      for (const viewOnly of [false, true]) {
        const f = path.join(tmp, `everywhere-${name}-${viewOnly}.html`); fs.writeFileSync(f, create(deck(foot, [chart(), chart()]), {viewOnly}).html);
        const p = await b.newPage({viewport: {width: 1100, height: 700}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(300);
        Object.assign(at, await p.evaluate(async viewOnly => {
          const line = cv => [...cv.querySelectorAll('[data-foot],[data-footer],.num')].map(d => [d.textContent.trim().slice(0, 9), ...['left', 'right', 'top'].map(k => Math.round(parseFloat(d.style[k]) || 0))]);
          if (viewOnly) return {viewer: line(document.querySelector('#vstrip .cv'))};
          const out = {canvas: line(canvas)}, seen = [], real = XMLSerializer.prototype.serializeToString;
          sheetOpen(); out.sheet = line(grid.children[0].querySelector('.cv')); sheetRender(); out.redrawn = line(grid.children[0].querySelector('.cv')); sheetClose();
          dispatchEvent(new Event('beforeprint')); out.print = line(document.querySelector('#print .cv')); dispatchEvent(new Event('afterprint'));
          XMLSerializer.prototype.serializeToString = function (n) { if (n.querySelectorAll) seen.push(line(n)); return real.call(this, n); }; HTMLAnchorElement.prototype.click = () => {};
          await exportPdf(); XMLSerializer.prototype.serializeToString = real; out.pdf = seen.find(l => l.length); return out;
        }, viewOnly));
        await p.close();
      }
      assert.ok(at.canvas.length >= 4, name);
      for (const where of ['sheet', 'redrawn', 'print', 'viewer', 'pdf']) at.canvas.forEach((row, k) => row.forEach((v, j) => assert.ok(j ? Math.abs(v - at[where][k][j]) <= 4 : v === at[where][k][0], `${name} footer, ${where}: ${at[where][k]} where the canvas has ${row} inside its 1px border`)));
    }
  } finally { await b.close(); }
});
