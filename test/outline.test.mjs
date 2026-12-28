import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {validate} from '../bin/validate.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-outline-'));
const model = () => ({w: 960, h: 540, title: 'outline', master: [{id: 'mark', x: 60, y: 60, w: 200, role: 'Label', text: 'Mark'}], slots: {panel: {x: 700, y: 60, w: 120, h: 80, bg: '#123456', bd: '1px dashed var(--line)'}}, slides: [{els: [
  {x: 60, y: 120, w: 400, role: 'Body', text: 'A plain text box'},
  {x: 60, y: 200, w: 200, h: 100, bg: '#1f6f78'},
  {x: 300, y: 200, w: 200, h: 100, box: 1, role: 'Body', text: 'Boxed words'},
  {slot: 'panel'},
  {x: 540, y: 200, w: 120, h: 80, bd: '3px solid var(--accent)'},
  {x: 60, y: 360, line: [300, 360], h: 3},
  {x: 540, y: 320, donut: 40, w: 80},
]}, {els: []}]});
const launch = async (m = model()) => {
  const f = path.join(tmp, 'outline.html'); fs.writeFileSync(f, create(m).html);
  const b = await pw.chromium.launch(), p = await (await b.newContext({viewport: {width: 1280, height: 800}, reducedMotion: 'reduce'})).newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(String(e)));
  await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
  return {b, p, f};
};
const select = (p, n) => p.evaluate(n => { sel.clear(); placeTb(); sel.add(n); render(); placeTb(); }, n);
const row = (p, n) => p.evaluate(n => slide().els[n], n);
const edge = (p, n) => p.$eval(`.el[data-n="${n}"]`, e => { const c = getComputedStyle(e); return [c.borderTopWidth, c.borderTopStyle, c.borderTopColor]; });
const dots = (p, q = '#tb .sw') => p.$$eval(q, s => s.filter(x => x.getClientRects().length).map(x => x.style.backgroundColor));
const segments = p => p.$$eval('#tb .seg', s => s.filter(x => x.getClientRects().length).map(x => x.id));

live('one button in front of the colours of a text box switches them from the text to its outline, with the same colours in the same places', async () => {
  const {b, p} = await launch(); try {
    await select(p, 0);
    assert.equal(await p.locator('#tb .aim').count(), 1);
    assert.match(await p.getAttribute('#tb .aim', 'aria-label'), /^Text color/);
    const before = [await dots(p), await segments(p)];
    await p.click('#tb .aim');
    assert.match(await p.getAttribute('#tb .aim', 'aria-label'), /^Outline color/);
    assert.deepEqual([await dots(p), await segments(p)], before, 'no colour and no segment comes or goes');
    assert.equal(await p.locator('#tb .sw.on').count(), 0, 'no outline yet');
    await p.click('#tb [data-edge="var(--muted)"]');
    assert.equal((await row(p, 0)).bd, '2px solid var(--muted)');
    assert.equal((await row(p, 0)).color, undefined, 'the text keeps its colour');
    assert.deepEqual([await dots(p), await segments(p)], before, 'an outlined text box keeps one row of colours');
    assert.equal(await p.getAttribute('#tb .sw.on', 'data-edge'), 'var(--muted)');
    await p.click('#tb .sw.on');
    assert.equal('bd' in await row(p, 0), false, 'the chosen colour pressed again takes the outline away');
    await p.keyboard.press('ControlOrMeta+z');
    assert.match((await row(p, 0)).bd, /var\(--muted\)$/, 'undo brings it back');
    await select(p, 1); await select(p, 0);
    assert.match(await p.getAttribute('#tb .aim', 'aria-label'), /^Text color/, 'a new selection starts on the text');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('on a box the button switches between fill and outline, and the outline keeps the width and the dash it had', async () => {
  const {b, p} = await launch(); try {
    await select(p, 1);
    assert.match(await p.getAttribute('#tb .aim', 'aria-label'), /^Fill color/);
    const before = await dots(p); await p.click('#tb .aim');
    assert.deepEqual(await dots(p), before);
    await p.click('#tb [data-edge="var(--fg)"]');
    assert.equal((await row(p, 1)).bg, '#1f6f78'); assert.equal((await row(p, 1)).bd, '3px solid var(--fg)');
    await select(p, 2);
    assert.equal(await p.locator('#tb .aim').count(), 1, 'a box with words has one button, on its fill');
    await p.click('#tb .aim');
    assert.equal(await p.getAttribute('#tb .sw.on[data-edge]', 'data-edge'), 'var(--accent)', 'the edge a box is drawn with is marked');
    await p.click('#tb .sw.on[data-edge]');
    assert.equal((await row(p, 2)).bd, 'none'); assert.equal((await edge(p, 2))[1], 'none');
    await select(p, 3); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]');
    assert.equal((await row(p, 3)).bd, '1px dashed var(--accent)');
    await p.click('#tb .sw.on[data-edge]');
    assert.equal((await row(p, 3)).bd, 'none', 'an outline that comes from the layout goes too');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('a frame that is only an outline never vanishes, and lines and rings get no outline button', async () => {
  const {b, p} = await launch(); try {
    await select(p, 4); await p.click('#tb .aim'); await p.click('#tb .sw.on[data-edge]');
    assert.equal((await row(p, 4)).bd, '3px solid var(--accent)');
    for (const n of [5, 6]) { await select(p, n); assert.equal(await p.locator('#tb .aim').count(), 0); assert.ok(await p.locator('#tb-fills .sw').count() > 0); }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('an outline colour the toolbar does not offer takes the last place, so it can be taken away', async () => {
  const m = model(); m.slides[0].els[1].bd = '4px solid #a1b2c3'; m.slides[0].els[0].bd = '4px solid #a1b2c3';
  const {b, p} = await launch(m); try {
    for (const n of [0, 1]) {
      await select(p, n); await p.click('#tb .aim'); const shown = await dots(p);
      assert.ok(shown.length <= 8, shown.join(' ')); assert.equal(shown.at(-1), 'rgb(161, 178, 195)');
      await p.click('#tb .sw.on[data-edge]'); assert.equal('bd' in await row(p, n), false);
    }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('a press while you type keeps the words, and a master row takes its outline on this slide only', async () => {
  const {b, p} = await launch(); try {
    await p.locator('.el[data-n="0"]').dblclick(); await p.keyboard.press('End'); await p.keyboard.type(' typed');
    await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]');
    const r = await row(p, 0); assert.equal(r.text, 'A plain text box typed'); assert.match(r.bd, /var\(--accent\)$/);
    await select(p, 'm:mark'); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]');
    assert.match(await p.evaluate(() => slide().els.find(e => e.override === 'mark').bd), /var\(--accent\)$/);
    assert.match(await p.getAttribute('#tb .aim', 'aria-label'), /^Outline color/, 'the button stays where it was');
    assert.equal(await p.evaluate(() => deck.master[0].bd), undefined); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('an outline never pushes words that just fit onto a new line', async () => {
  const {b, p} = await launch(); try {
    const tall = n => p.evaluate(n => { const g = document.createRange(), d = canvas.querySelector(`.el[data-n="${n}"]`); g.setStart(d.firstChild, 0); g.setEnd(d.firstChild, d.firstChild.length); const r = g.getBoundingClientRect(); return [Math.round(r.height), r.width / (canvas.getBoundingClientRect().width / W)]; }, n);
    const [, wide] = await tall(0); await p.evaluate(w => { slide().els[0].w = w; save(); render(); }, Math.ceil(wide) + 1);
    await select(p, 0); const [line] = await tall(0);
    await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]');
    assert.equal((await tall(0))[0], line, 'one line, as before'); assert.equal((await row(p, 0)).w, Math.ceil(wide) + 5, 'the box gives the outline its room');
    await select(p, 2); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--fg)"]'); assert.equal((await row(p, 2)).w, 200, 'a box with room keeps its width');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

const stage = els => ({w: 960, h: 540, title: 'more', slots: {pill: {x: 60, y: 60, w: 200, role: 'Body', bd: '1px solid var(--line)'}}, master: [{id: 'frame', x: 600, y: 300, w: 100, h: 60, bd: '2px solid var(--accent)'}], slides: [{els}, {els: []}]});
const past = p => p.evaluate(() => history.length);

live('an outlined text box still takes a fill: the button has a third stop', async () => {
  const {b, p} = await launch(stage([{x: 60, y: 120, w: 'auto', role: 'Body', text: 'Pill', p: 'chip', bd: '1px solid var(--line)'}, {slot: 'pill', text: 'From a slot'}])); try {
    for (const n of [0, 1]) {
      await select(p, n); const stops = [];
      for (let k = 0; k < 4; k++) { stops.push((await p.getAttribute('#tb .aim', 'aria-label')).split(' ')[0]); if (k < 3) await p.click('#tb .aim'); }
      assert.deepEqual(stops, ['Text', 'Outline', 'Fill', 'Text']); assert.equal((await segments(p)).filter(x => /colors|fills/.test(x)).length, 1);
      await p.click('#tb .aim'); await p.click('#tb .aim'); await p.click('#tb [data-fill="var(--accent)"]');
      const r = await row(p, n); assert.equal(r.bg, 'var(--accent)'); assert.equal(r.color, undefined);
    }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('the button stays on its stop when a press adds or takes one away, however often it was pressed', async () => {
  const {b, p} = await launch(); try {
    const stop = async () => (await p.getAttribute('#tb .aim', 'aria-label')).split(' ')[0];
    for (const presses of [1, 3, 5]) {
      await select(p, 0); for (let k = 0; k < presses; k++) await p.click('#tb .aim');
      assert.equal(await stop(), 'Outline'); await p.click('#tb [data-edge="var(--accent)"]'); assert.equal(await stop(), 'Outline', `${presses} presses, outline on`);
      await p.click('#tb .sw.on[data-edge]'); assert.equal('bd' in await row(p, 0), false); assert.equal(await stop(), 'Outline', `${presses} presses, outline off`);
      await select(p, 1);
    }
    await select(p, 0); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]'); await p.click('#tb .aim'); assert.equal(await stop(), 'Fill');
    await p.click('#tb [data-fill="var(--muted)"]'); assert.equal(await stop(), 'Fill'); assert.equal((await row(p, 0)).bg, 'var(--muted)'); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('a clear frame keeps its outline, on a master too, and the press leaves no undo step and no copy', async () => {
  const {b, p} = await launch(stage([{x: 60, y: 60, w: 100, h: 60, bg: 'transparent', bd: '2px solid var(--accent)'}, {x: 200, y: 60, w: 100, h: 60, bg: 'none', bd: '2px solid var(--accent)'}])); try {
    for (const k of [0, 1, 'm:frame']) {
      await select(p, k); await p.click('#tb .aim'); const was = await past(p); await p.click('#tb .sw.on[data-edge]');
      assert.equal(await past(p), was, String(k)); assert.equal(await p.evaluate(() => slide().els.length), 2);
    }
    assert.deepEqual((await Promise.all([row(p, 0), row(p, 1)])).map(r => r.bd), ['2px solid var(--accent)', '2px solid var(--accent)']); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('the dots stay put for a block that wears a ninth fill', async () => {
  const many = Array.from({length: 12}, (_, k) => ({x: 40 + k * 70, y: 60, w: 50, h: 40, bg: `#${(0x203040 + k * 0x050301).toString(16)}`}));
  const {b, p} = await launch(stage([...many, ...many])); try {
    await select(p, 11); const before = await dots(p); assert.equal(before.length, 9); await p.click('#tb .aim'); assert.deepEqual(await dots(p), before); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('words on one line keep clear of a new outline', async () => {
  const {b, p} = await launch(stage([{x: 60, y: 60, w: 400, role: 'Body', nowrap: 1, text: 'One line that may not wrap'}])); try {
    const w = await p.evaluate(() => { const g = document.createRange(); g.selectNodeContents(canvas.querySelector('.el[data-n="0"]')); const w = Math.ceil(g.getBoundingClientRect().width / (canvas.getBoundingClientRect().width / W)); slide().els[0].w = w; save(); render(); return w; });
    await select(p, 0); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]');
    assert.equal((await row(p, 0)).w, w + 4); assert.ok(await p.evaluate(() => { sel.clear(); render(); const e = canvas.querySelector('.el[data-n="0"]'); return e.scrollWidth <= e.clientWidth; }), 'nothing runs into the outline'); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('a line or a ring with words keeps its fills and gets no outline, and an outline of no width gets one you can see', async () => {
  const {b, p} = await launch(stage([{x: 60, y: 200, line: [300, 200], h: 3, role: 'Label', text: 'a'}, {x: 400, y: 200, donut: 40, w: 80, role: 'Label', text: 'b'}, {x: 60, y: 300, w: 200, role: 'Body', text: 'c', bd: '0px solid red'}])); try {
    for (const n of [0, 1]) { await select(p, n); assert.equal(await p.locator('#tb .aim').count(), 0); assert.ok(await p.locator('#tb-fills .sw').count() > 0); }
    await select(p, 2); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--accent)"]'); assert.equal((await row(p, 2)).bd, '2px solid var(--accent)'); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('the outline is in the saved file, after a reload, in the viewer, in the contact sheet and in the PDF', async () => {
  const {b, p} = await launch(); try {
    await select(p, 1); await p.click('#tb .aim'); await p.click('#tb [data-edge="var(--fg)"]');
    const want = await edge(p, 1), saved = await p.evaluate(() => fileHtml());
    await p.reload(); await p.waitForTimeout(150); assert.deepEqual(await edge(p, 1), want, 'after a reload');
    const paper = await p.evaluate(() => { dispatchEvent(new Event('beforeprint')); const c = getComputedStyle(document.querySelector('#print .el[data-n="1"]')); return [c.borderTopWidth, c.borderTopStyle, c.borderTopColor]; });
    assert.deepEqual(paper, want, 'on paper');
    await p.evaluate(() => dispatchEvent(new Event('afterprint'))); await p.keyboard.press('c');
    assert.equal(await p.$eval('#grid .cell .el[data-n="1"]', e => getComputedStyle(e).borderTopColor), want[2], 'in the contact sheet');
    const f = path.join(tmp, 'saved.html'); fs.writeFileSync(f, saved);
    const q = await (await b.newContext({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true})).newPage(); await q.goto(pathToFileURL(f).href); await q.waitForSelector('#vstrip .vpage .el[data-n="1"]');
    assert.equal(await q.$eval('#vstrip .vpage .el[data-n="1"]', e => getComputedStyle(e).borderTopColor), want[2], 'in the viewer');
    const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 30000}), p.click('#pdf')]);
    const pdf = fs.readFileSync(await dl.path()), m = /\/Width (\d+) \/Height \d+ \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(pdf.toString('latin1'));
    const rgb = zlib.inflateSync(pdf.subarray(m.index + m[0].length, m.index + m[0].length + +m[2])), at = (x, y) => { const s = m[1] / 960, o = (Math.round(y * s) * m[1] + Math.round(x * s)) * 3; return [...rgb.subarray(o, o + 3)]; };
    assert.ok(at(61, 250).every(v => v > 200) && at(160, 250)[0] < 80, 'in the PDF: ' + at(61, 250) + ' beside ' + at(160, 250));
    assert.deepEqual(validate(await p.evaluate(() => structuredClone(deck))).errors, []); assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
