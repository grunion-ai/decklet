import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-fill-'));
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==';
const SERIES = '#FF8800';
const model = () => ({w: 960, h: 540, title: 'fill', master: [{id: 'mk', x: 860, y: 20, w: 40, h: 40, bg: 'var(--accent)'}], slides: [{els: [
  {x: 300, y: 120, w: 80, h: 240, bar: 1, bg: 'var(--accent)'},
  {x: 300, y: 92, w: 80, role: 'Label', align: 'center', text: '380'},
  {x: 300, y: 366, w: 80, role: 'Label', align: 'center', text: 'JUL'},
  {x: 480, y: 120, w: 160, h: 60, box: 1, text: 'Boxed', role: 'Body'},
  {x: 480, y: 220, donut: 40, w: 80},
  {x: 480, y: 340, line: [700, 340], h: 3},
  {x: 720, y: 120, w: 80, h: 80, img: PIXEL},
  {x: 60, y: 460, w: 300, role: 'Body', text: 'plain text'},
  {x: 720, y: 300, w: 80, h: 80, bg: SERIES},
]}]});
const launch = async () => {
  const f = path.join(tmp, 'fill.html'); fs.writeFileSync(f, create(model()).html);
  const b = await pw.chromium.launch(); const p = await (await b.newContext({viewport: {width: 1280, height: 800}})).newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(String(e)));
  await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
  return {b, p};
};
const select = (p, n) => p.evaluate(n => { sel.clear(); sel.add(n); render(); placeTb(); }, n);
const row = (p, n) => p.evaluate(n => slide().els[n], n);
const seen = (p, id) => p.$eval(id, e => !e.hidden);

live('a block shows fill swatches and a swatch paints the block, undoably', async () => {
  const {b, p} = await launch(); try {
    await select(p, 0);
    assert.equal(await seen(p, '#tb-fills'), true, 'a bar takes a fill');
    assert.equal(await seen(p, '#tb-colors'), false, 'a bar has no text colour');
    const fills = await p.$$eval('#tb-fills .sw', s => s.map(x => x.dataset.fill));
    assert.ok(fills.includes('var(--fg)'), 'the deck tokens are offered');
    assert.ok(fills.includes(SERIES), 'a literal fill already in the deck is offered');
    assert.ok(fills.length <= 8, `at most eight: ${fills}`);
    assert.equal(await p.$eval('#tb-fills .sw.on', s => s.dataset.fill), 'var(--accent)', 'the current fill is marked');
    await p.click(`#tb-fills [data-fill="${SERIES}"]`);
    assert.equal((await row(p, 0)).bg, SERIES);
    assert.equal(await p.$eval('.el[data-n="0"]', e => getComputedStyle(e).backgroundColor), 'rgb(255, 136, 0)');
    assert.equal(await p.$eval('#tb-fills .sw.on', s => s.dataset.fill), SERIES, 'the toolbar stays and marks the new fill');
    await p.keyboard.press('ControlOrMeta+z');
    assert.equal((await row(p, 0)).bg, 'var(--accent)', 'undo restores the fill');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('every painted kind stores the fill where it paints, and unpainted rows get none', async () => {
  const {b, p} = await launch(); try {
    await select(p, 3);
    assert.equal(await seen(p, '#tb-colors'), true, 'a box with text keeps its text colours');
    assert.equal(await seen(p, '#tb-fills'), true, 'and takes a fill');
    assert.equal(await p.$eval('#tb-fills .sw.on', s => getComputedStyle(s).backgroundColor), await p.$eval('.el[data-n="3"]', e => getComputedStyle(e).backgroundColor), 'a default box fill is marked');
    await p.click('#tb-fills [data-fill="var(--muted)"]');
    assert.equal((await row(p, 3)).bg, 'var(--muted)');
    await select(p, 4);
    await p.click('#tb-fills [data-fill="var(--muted)"]');
    assert.equal((await row(p, 4)).color, 'var(--muted)', 'a donut paints from color');
    assert.equal((await row(p, 4)).bg, undefined);
    await select(p, 5);
    await p.click('#tb-fills [data-fill="var(--muted)"]');
    assert.equal((await row(p, 5)).bg, 'var(--muted)', 'a line paints from bg');
    await select(p, 6);
    assert.equal(await seen(p, '#tb-fills'), false, 'an image takes no fill');
    await select(p, 7);
    assert.equal(await seen(p, '#tb-fills'), false, 'plain text takes no fill');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('filling a master row forks it to this slide', async () => {
  const {b, p} = await launch(); try {
    await p.evaluate(() => { sel.clear(); sel.add('m:' + deck.master[0].id); render(); placeTb(); });
    await p.click('#tb-fills [data-fill="var(--muted)"]');
    const {forked, master} = await p.evaluate(() => ({forked: slide().els.at(-1), master: deck.master[0].bg}));
    assert.equal(forked.bg, 'var(--muted)');
    assert.equal(master, 'var(--accent)', 'the master keeps its fill');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('no divider trails the last visible toolbar segment', async () => {
  const {b, p} = await launch(); try {
    await select(p, 6);
    const edges = await p.$eval('#tb-inline', e => { const s = getComputedStyle(e); return [s.borderLeftWidth, s.borderRightWidth]; });
    assert.deepEqual(edges, ['0px', '0px'], 'the link button alone has no divider');
    await select(p, 0);
    assert.equal(await p.$eval('#tb-fills', e => getComputedStyle(e).borderLeftWidth), '1px', 'segments still divide from each other');
  } finally { await b.close(); }
});

live('a deck with many fills offers eight: its tokens, then the fills blocks use most, and always the one the block wears', async () => {
  const tint = k => `#${(0x203040 + k * 0x050301).toString(16)}`, box = (bg, k) => ({x: 40 + (k % 12) * 70, y: 60 + Math.floor(k / 12) * 60, w: 50, h: 40, bg});
  const m = {w: 960, h: 540, title: 'many', slides: [{els: [...Array.from({length: 20}, (_, k) => box(tint(k), k)), box('#00aa55', 20), box('#00aa55', 21), box('linear-gradient(red, blue)', 22), box('transparent', 23)]}]};
  const f = path.join(tmp, 'many.html'); fs.writeFileSync(f, create(m).html);
  const b = await pw.chromium.launch(); try {
    const p = await b.newPage({viewport: {width: 1280, height: 800}}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
    const fills = async n => { await select(p, n); return p.$$eval('#tb-fills .sw', s => s.map(x => [x.dataset.fill, x.classList.contains('on')])); };
    const last = await fills(19), names = last.map(x => x[0]);
    assert.ok(names.includes('var(--accent)') && names.includes('#00aa55') && names.length <= 9, names.join(' '));
    assert.deepEqual(last.filter(x => x[1]).map(x => x[0]), [tint(19)], 'the fill the block wears is there and marked');
    assert.ok(!names.some(n => /gradient|transparent/.test(n)), 'only plain colours are offered');
    assert.deepEqual((await fills(21)).map(x => x[0]).filter(n => n !== tint(0)).length <= 8, true);
  } finally { await b.close(); }
});

live('the toolbar never sits on the slide buttons, not for a backdrop as big as the slide and not for a row on its last line', async () => {
  const m = {w: 960, h: 540, title: 'low', slides: [{els: [{x: 0, y: 0, w: 960, h: 540, bg: 'var(--box)'}, {x: 60, y: 490, w: 300, role: 'Body', text: 'A line near the foot'}, {x: 60, y: 516, w: 300, role: 'Label', text: 'The last line'}, {x: 60, y: 430, w: 80, h: 100, bg: 'var(--accent)'}]}, {els: []}]};
  const f = path.join(tmp, 'low.html'); fs.writeFileSync(f, create(m).html);
  const b = await pw.chromium.launch(); try {
    for (const size of [{width: 1280, height: 800}, {width: 900, height: 560}]) {
      const p = await b.newPage({viewport: size}); await p.goto(pathToFileURL(f).href); await p.waitForTimeout(150);
      for (const n of [0, 1, 2, 3]) {
        await select(p, n);
        const at = await p.evaluate(() => { const r = q => document.querySelector(q).getBoundingClientRect(), t = r('#tb'); return {over: t.bottom - r('#hud').top, top: t.top, free: ['#prev', '#next'].every(q => { const c = r(q), e = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); return !!e && !!e.closest(q); })}; });
        assert.ok(at.over <= 0 && at.top >= 4 && at.free, `row ${n} at ${size.width}px: ${JSON.stringify(at)}`);
      }
      await p.close();
    }
  } finally { await b.close(); }
});

live('the swatches keep their places while you use them', async () => {
  const {b, p} = await launch(); try {
    const names = n => select(p, n).then(() => p.$$eval('#tb-fills .sw', s => s.map(x => x.dataset.fill)));
    const before = await names(0); for (const n of [0, 3, 8]) { assert.deepEqual(await names(n), before); await p.click('#tb-fills [data-fill="var(--muted)"]'); }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

test.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
