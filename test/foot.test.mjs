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
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-foot-'));

const RIGHT = {id: 'foot', footer: 1, right: 60, y: 506, w: 'auto', role: 'Label', nowrap: 1, text: 'Landscape · Sep 2026'};
const LEFT = {id: 'foot', footer: 1, x: 60, y: 506, w: 340, role: 'Label', text: 'Landscape · Sep 2026'};
const chart = (extra = []) => ({layout: 'chart', els: [{slot: 'supertitle', text: 'Market'}, {slot: 'title', text: 'Tickets climb through the week'},
  {slot: 'subtitle', text: 'Desk count, Monday to Thursday.'}, {slot: 'chart', bg: 'var(--box)'}, {slot: 'takeaway', text: 'Thursday carries half again what Monday does.'},
  {slot: 'source', text: 'Source · desk log, one week'}, {slot: 'legend', text: '● tickets'}, ...extra]});
const deck = (foot, slides) => ({w: 960, h: 540, title: 'foot', styles: {margin: 60}, density: 'reading', master: [foot], slides});

test('K17: source and legend are foot-line slots; the note has no generic seat in the lower third', () => {
  assert.equal(DENSE.source.foot, 'left', 'the source joins the footer line on the left');
  assert.equal(DENSE.legend.foot, 'right', 'the legend joins the same line, left of the deck name');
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
