import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {create} from '../bin/create.mjs';
import {projects} from './helpers/projects.mjs';

let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-viewer-'));
const tpl = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'template.html'), 'utf8');
const NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const model = (n = 5) => ({w: 960, h: 540, title: 'viewer', slides: NAMES.slice(0, n).map((t, k) => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: t}, ...(k ? [] : [{x: 380, y: 300, w: 200, h: 80, bg: 'var(--accent)', radius: 8, href: '#3'}])]}))});
const TOUCH = [['chromium', 'Pixel 7'], ['chromium', 'Pixel 7 landscape'], ['chromium', 'Galaxy Tab S4'], ['chromium', 'Galaxy Tab S4 landscape'], ['webkit', 'iPhone 14'], ['webkit', 'iPhone 14 landscape'], ['webkit', 'iPad Mini'], ['webkit', 'iPad Mini landscape']].filter(([e]) => projects([e]).length);
const PHONES = TOUCH.filter(([, d]) => d === 'Pixel 7' || d === 'iPhone 14');

const open = async (eng, ctxOpts, m = model(), name = 'viewer.html') => {
  const b = await pw[eng].launch(); const ctx = await b.newContext({acceptDownloads: true, ...ctxOpts}); const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(String(e))); p.on('console', x => { if (x.type() === 'error') p.errs.push('console: ' + x.text()); });
  const f = path.join(tmp, eng + '-' + name); fs.writeFileSync(f, create(m).html);
  await p.goto(pathToFileURL(f).href); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(250);
  return {b, ctx, p};
};
const onDevice = (eng, dev, m, name) => open(eng, pw.devices[dev], m, name);
const at = p => p.evaluate(() => [i, Math.round(vstrip.scrollLeft / vstrip.clientWidth)]);
const rest = async (p, want) => { await p.waitForFunction(w => i === w && Math.abs(vstrip.scrollLeft - w * vstrip.clientWidth) < 2, want, {timeout: 5000}).catch(() => {}); await p.waitForTimeout(160); return at(p); };
const box = (p, s) => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return {x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom}; }, s);
const tapOn = async (p, s) => { const r = await box(p, s); await p.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); await p.waitForTimeout(120); };
const tapStrip = async (p, fx, fy = .25) => { const r = await box(p, '#vstrip'); await p.touchscreen.tap(r.x + r.w * fx, r.y + r.h * fy); };
const shown = (p, ids) => p.evaluate(ids => ids.filter(id => { const e = document.getElementById(id); return e && e.getClientRects().length > 0; }), ids);
const HUD = ['hud', 'prev', 'next', 'autosave', 'addbtn', 'dup', 'undobtn', 'delbtn', 'snap', 'spell', 'pdf', 'grid-btn', 'fs', 'help', 'bug', 'tb'];

test('viewer: the markup, the print rule and the detection live in the template itself', () => {
  for (const id of ['viewer', 'vview', 'vstrip', 'vdots', 'vtrack', 'vthumbs', 'vgrid', 'vdock', 'vpill', 'vslides', 'vexport', 'vmenu', 'vhtml', 'vpdf']) assert.match(tpl, new RegExp(`id="${id}"`), id);
  assert.match(tpl, /<div id="viewer" hidden>/);
  assert.match(tpl, /@media print\{\n\s*#wrap,[^{]*\{display:none!important\}\n\s*#viewer\{display:none!important\}/);
  assert.match(tpl, /matchMedia\(deck\.viewOnly&&!self\.deckletTool\?'all':'\(pointer:coarse\)'\)/);
  assert.match(tpl, /#vstrip\{[^}]*scroll-snap-type:x mandatory[^}]*\}/);
  assert.doesNotMatch(tpl.slice(tpl.indexOf('id="viewer"'), tpl.indexOf('id="toast"')), /https?:\/\//);
});

for (const [eng, dev] of TOUCH) live(`viewer on ${dev} (${eng}): a touch screen opens the viewer, the slide fits clear of the pill, taps and bubbles turn the page, Slides lists thumbnails, a link is followed`, async () => {
  const {b, p} = await onDevice(eng, dev, model(5), dev.replace(/ /g, '-') + '.html');
  try {
    const vp = pw.devices[dev].viewport, wide = vp.width > vp.height, phone = Math.min(vp.width, vp.height) < 600;
    assert.deepEqual(await p.evaluate(() => [document.body.classList.contains('viewer'), viewer.hidden, vstrip.children.length, i]), [true, false, 5, 0], 'viewer on, one page per slide, slide 1');
    assert.deepEqual(await shown(p, HUD), [], 'no editor toolbar on screen');
    assert.deepEqual(await p.evaluate(() => [...vpill.querySelectorAll(':scope > button')].map(x => [x.textContent.trim(), x.getBoundingClientRect().width >= 44, x.getBoundingClientRect().height >= 44])), [['Slides', true, true], ['Export', true, true]], 'the pill holds Slides and Export at 44px');
    const fit = await p.evaluate(() => { const f = vstrip.children[0].firstChild.getBoundingClientRect(), d = vdock.getBoundingClientRect(), side = viewer.classList.contains('side'); return {l: f.left, t: f.top, r: f.right, b: f.bottom, clear: side ? f.right <= d.left + 1 : f.bottom <= d.top + 1, side, vw: document.documentElement.clientWidth, vh: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, text: vstrip.children[0].textContent.includes('One')}; });
    assert.ok(fit.l >= 0 && fit.t >= 0 && fit.r <= fit.vw && fit.b <= fit.vh && fit.clear && fit.sw === fit.vw && fit.text, 'slide 1 drawn, on screen, clear of the pill, no sideways page scroll: ' + JSON.stringify(fit));
    assert.equal(fit.side, wide && phone, 'the pill docks on the right edge only on a phone held sideways');
    assert.match(await p.evaluate(() => getComputedStyle(vstrip).scrollSnapType), /x mandatory/);

    await tapStrip(p, .5); await p.waitForTimeout(300);
    assert.deepEqual(await at(p), [0, 0], 'a tap in the middle does nothing');
    await tapStrip(p, .1); await p.waitForTimeout(300);
    assert.deepEqual(await at(p), [0, 0], 'a tap on the left of slide 1 stays put');
    await tapStrip(p, .9);
    assert.deepEqual(await rest(p, 1), [1, 1], 'a tap on the right fifth goes forward');
    await tapStrip(p, .1);
    assert.deepEqual(await rest(p, 0), [0, 0], 'a tap on the left fifth goes back');
    for (let k = 0; k < 3; k++) { await tapStrip(p, .9); await p.waitForTimeout(70); }
    assert.deepEqual(await rest(p, 3), [3, 3], 'three quick taps land three slides on');
    await tapStrip(p, .9); await rest(p, 4); await tapStrip(p, .9); await p.waitForTimeout(300);
    assert.deepEqual(await at(p), [4, 4], 'a tap past the last slide stays put');

    assert.deepEqual(await p.evaluate(() => [vtrack.children.length, [...vtrack.children].findIndex(x => x.classList.contains('on'))]), [5, 4], 'one bubble per slide, the current one lit');
    await tapOn(p, '#vtrack button:nth-child(2)');
    assert.deepEqual(await rest(p, 1), [1, 1], 'a tap on bubble 2 jumps to slide 2');

    await tapOn(p, '#vslides'); await p.waitForTimeout(200);
    const th = await p.evaluate(() => { const v = vthumbs.getBoundingClientRect(), rs = [...vgrid.children].map(c => c.getBoundingClientRect()), top = Math.round(rs[0].top); return {open: !vthumbs.hidden, n: rs.length, cols: rs.filter(r => Math.round(r.top) === top).length, whole: rs.filter(r => r.top >= v.top - 1 && r.bottom <= v.bottom + 1).length, on: [...vgrid.children].findIndex(c => c.classList.contains('on')), text: vgrid.children[2].textContent.includes('Three'), pressed: vslides.getAttribute('aria-pressed')}; });
    assert.deepEqual([th.open, th.n, th.on, th.text, th.pressed], [true, 5, 1, true, 'true'], 'Slides opens a thumbnail per slide with the current one marked');
    assert.equal(th.cols, wide ? 3 : phone ? 1 : 2, 'columns follow the screen');
    if (phone && !wide) assert.equal(th.whole, 3, 'a phone held upright shows three whole thumbnails stacked');
    await p.evaluate(() => vgrid.children[4].scrollIntoView({block: 'center'})); await p.waitForTimeout(200);
    await tapOn(p, '#vgrid button:nth-child(5)');
    assert.deepEqual(await rest(p, 4), [4, 4], 'a tap on thumbnail 5 opens slide 5');
    assert.equal(await p.evaluate(() => vthumbs.hidden), true, 'and closes the thumbnails');

    await tapOn(p, '#vtrack button:nth-child(1)'); await rest(p, 0);
    const lk = await p.evaluate(() => { const r = vstrip.children[0].querySelector('a[href="#3"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await p.touchscreen.tap(lk[0], lk[1]);
    assert.deepEqual(await rest(p, 2), [2, 2], 'a tap on an in-deck link follows it');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const [eng, dev] of PHONES) live(`viewer on ${dev} (${eng}): past seven slides the bubbles keep a nine-wide window, and a rotated screen keeps the slide`, async () => {
  const {b, p} = await onDevice(eng, dev, model(12), 'long.html');
  try {
    const seen = () => p.evaluate(() => [...vtrack.children].filter(x => +x.style.getPropertyValue('--s') > 0).length);
    assert.equal(await p.evaluate(() => vtrack.children.length), 12);
    assert.ok(await seen() <= 9, 'at slide 1');
    await p.evaluate(() => { i = 6; render(); }); await rest(p, 6);
    assert.ok(await seen() <= 9, 'at slide 7');
    assert.equal(await p.evaluate(() => [...vtrack.children].findIndex(x => x.classList.contains('on'))), 6);
    const vp = pw.devices[dev].viewport; await p.setViewportSize({width: vp.height, height: vp.width}); await p.waitForTimeout(400);
    assert.deepEqual(await rest(p, 6), [6, 6], 'still on slide 7 after the turn');
    const fit = await p.evaluate(() => { const f = vstrip.children[6].firstChild.getBoundingClientRect(); return f.left >= 0 && f.top >= 0 && f.right <= document.documentElement.clientWidth && f.bottom <= document.documentElement.clientHeight; });
    assert.ok(fit, 'and the slide fits the turned screen');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const [eng, dev] of PHONES) live(`viewer on ${dev} (${eng}): Export opens Download HTML and Download PDF, and each writes its file`, async () => {
  const {b, p} = await onDevice(eng, dev, model(4), 'export.html');
  try {
    await tapOn(p, '#vexport');
    const m = await p.evaluate(() => { const r = vmenu.getBoundingClientRect(); return {open: !vmenu.hidden, rows: [...vmenu.querySelectorAll('button')].map(x => x.textContent), on: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, exp: vexport.getAttribute('aria-expanded')}; });
    assert.deepEqual(m, {open: true, rows: ['Download HTML', 'Download PDF'], on: true, exp: 'true'});
    let [dl] = await Promise.all([p.waitForEvent('download', {timeout: 20000}), tapOn(p, '#vhtml')]);
    assert.match(dl.suggestedFilename(), /\.html$/); assert.doesNotMatch(dl.suggestedFilename(), /\d\d-\d\d-\d\d/, 'a reader\'s copy keeps the deck\'s own name');
    const html = fs.readFileSync(await dl.path(), 'utf8');
    assert.ok(html.includes('id="viewer"') && html.includes('Four'), 'the copy is the whole deck, viewer included');
    assert.equal(await p.evaluate(() => vmenu.hidden), true, 'the menu closes after a pick');
    await tapOn(p, '#vexport');
    [dl] = await Promise.all([p.waitForEvent('download', {timeout: 60000}), tapOn(p, '#vpdf')]);
    assert.match(dl.suggestedFilename(), /\.pdf$/);
    const pdf = fs.readFileSync(await dl.path()).toString('latin1');
    assert.equal((pdf.match(/\/Type\s*\/Page(?![s])/g) || []).length, 4, 'one PDF page per slide');
    await tapOn(p, '#vexport'); await tapStrip(p, .5); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => vmenu.hidden), true, 'a tap outside closes the menu');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

if (projects(['chromium']).length) live('viewer on Pixel 7 (chromium): a finger swipe follows the strip and snaps one slide on, a short drag springs back', async () => {
  const {b, ctx, p} = await onDevice('chromium', 'Pixel 7', model(5), 'swipe.html');
  try {
    const cdp = await ctx.newCDPSession(p), r = await box(p, '#vstrip');
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x, y}]});
    const drag = async (from, dist, ms) => {
      const x = r.x + r.w * from, y = r.y + r.h * .3, steps = 12;
      await touch('touchStart', x, y);
      for (let k = 1; k <= steps; k++) { await touch('touchMove', x + r.w * dist * k / steps, y); await p.waitForTimeout(ms / steps); }
      await touch('touchEnd');
    };
    await drag(.7, -.6, 150);
    assert.deepEqual(await rest(p, 1), [1, 1], 'swipe left: slide 2');
    await drag(.3, .6, 150);
    assert.deepEqual(await rest(p, 0), [0, 0], 'swipe right: slide 1');
    await drag(.7, -.2, 500); await p.waitForTimeout(600);
    assert.deepEqual(await at(p), [0, 0], 'a fifth of the screen springs back');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

if (projects(['chromium']).length) live('viewer: a mouse keeps the editor at any width, and arrow keys still turn the page', async () => {
  for (const viewport of [{width: 1280, height: 800}, {width: 700, height: 800}]) {
    const {b, p} = await open('chromium', {viewport}, model(4), 'desk.html');
    try {
      assert.deepEqual(await p.evaluate(() => [document.body.classList.contains('viewer'), viewer.hidden, viewer.getClientRects().length, vstrip.children.length]), [false, true, 0, 0], `no viewer at ${viewport.width}`);
      assert.ok((await shown(p, ['hud', 'prev', 'next', 'addbtn', 'grid-btn', 'fs'])).length === 6, 'the editor toolbar is there');
      const r = await p.evaluate(() => { const c = canvas.getBoundingClientRect(); return c.width > 100 && c.left >= 0 && c.right <= innerWidth; });
      assert.ok(r, 'the canvas is on screen');
      await p.keyboard.press('ArrowRight'); assert.equal(await p.evaluate(() => i), 1);
      assert.deepEqual(p.errs, []);
    } finally { await b.close(); }
  }
});

if (projects(['chromium']).length) live('viewer on Pixel 7 (chromium): a keyboard turns the page and opens nothing else, a forced present mode still takes the screen, print never carries the viewer', async () => {
  const {b, p} = await onDevice('chromium', 'Pixel 7', model(4), 'keys.html');
  try {
    await p.keyboard.press('ArrowRight');
    assert.deepEqual(await rest(p, 1), [1, 1]);
    await p.keyboard.press('ArrowLeft');
    assert.deepEqual(await rest(p, 0), [0, 0]);
    for (const k of ['c', 'Escape', 'g', 'Delete']) await p.keyboard.press(k);
    assert.deepEqual(await p.evaluate(() => [sheet.hidden, deck.slides.length, deck.slides[0].els.length]), [true, 4, 2], 'no sheet, nothing deleted');
    await p.evaluate(() => setPresent(true, true)); await p.waitForTimeout(150);
    assert.deepEqual(await p.evaluate(() => [viewer.getClientRects().length, canvas.getBoundingClientRect().width > 100]), [0, true], 'presenting shows the canvas');
    await p.evaluate(() => setPresent(false)); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => viewer.getClientRects().length > 0), true, 'and the viewer returns');
    await p.emulateMedia({media: 'print'});
    assert.equal(await p.evaluate(() => getComputedStyle(viewer).display), 'none', 'print hides the viewer');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

test('view-only: validate takes true or false and refuses anything else', async () => {
  const {validate} = await import('../bin/validate.mjs');
  const codes = v => validate({...create(model(2)).deck, viewOnly: v}).errors.filter(e => /viewOnly/.test(e));
  assert.deepEqual(codes(true), []); assert.deepEqual(codes(false), []);
  assert.equal(codes('yes').length, 1, 'a string is refused');
  assert.equal(codes(1).length, 1, 'a number is refused');
});

test('view-only: create stamps the option from the model, the option argument and the --view-only flag', async () => {
  const {blockOf} = await import('../lib/edits.mjs');
  const {execFileSync} = await import('node:child_process');
  const read = html => blockOf(html, 'DECK').viewOnly;
  assert.equal(read(create(model(2)).html), undefined, 'off by default');
  assert.equal(read(create({...model(2), viewOnly: true}).html), true);
  assert.equal(read(create(model(2), {viewOnly: true}).html), true);
  const m = path.join(tmp, 'flag.json'), out = path.join(tmp, 'flag.html'); fs.writeFileSync(m, JSON.stringify(model(4)));
  execFileSync(process.execPath, [fileURLToPath(new URL('../bin/create.mjs', import.meta.url)), '--model', m, '--out', out, '--view-only'], {stdio: 'pipe'});
  assert.equal(read(fs.readFileSync(out, 'utf8')), true);
});

for (const eng of projects(['chromium', 'webkit']).map(p => p.name ?? p)) live(`view-only (${eng}): a mouse and keyboard get the viewer, and no gesture or key changes the deck`, async () => {
  const {b, p} = await open(eng, {viewport: {width: 1280, height: 800}}, {...model(4), viewOnly: true}, 'view-only.html');
  try {
    assert.deepEqual(await p.evaluate(() => [document.body.classList.contains('viewer'), viewer.hidden, vstrip.children.length]), [true, false, 4], 'the viewer is on with every slide');
    assert.deepEqual(await shown(p, ['hud', 'prev', 'next', 'addbtn', 'grid-btn', 'fs']), [], 'the editor toolbar is hidden');
    assert.deepEqual(await shown(p, ['vslides', 'vexport']), ['vslides', 'vexport'], 'the viewer bar is there');
    const before = await p.evaluate(() => JSON.stringify(deck));
    const r = await p.evaluate(() => { const c = vstrip.children[0].querySelector('.el').getBoundingClientRect(); return {x: c.left + c.width / 2, y: c.top + c.height / 2}; });
    await p.mouse.dblclick(r.x, r.y); await p.keyboard.type('changed');
    await p.mouse.move(r.x, r.y); await p.mouse.down(); await p.mouse.move(r.x + 120, r.y + 60, {steps: 6}); await p.mouse.up();
    for (const k of [...(eng === 'webkit' ? [] : ['Backspace']), 'Delete', 'Meta+d', 'Control+d', 'g', 'f', 'Escape', 'Meta+z']) await p.keyboard.press(k);
    await p.waitForTimeout(300);
    assert.equal(await p.evaluate(() => JSON.stringify(deck)), before, 'the deck is unchanged');
    assert.equal(await p.evaluate(() => document.querySelectorAll('[contenteditable=true]').length), 0, 'no row opened for typing');
    assert.deepEqual(await p.evaluate(() => [document.body.classList.contains('present'), document.body.classList.contains('viewer')]), [false, true], 'still the viewer');
    await p.evaluate(() => { i = 0; render(); }); await p.keyboard.press('ArrowRight'); assert.equal(await p.evaluate(() => i), 1, 'the right arrow turns the page');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const eng of projects(['chromium', 'webkit']).map(p => p.name ?? p)) live(`view-only (${eng}): a downloaded copy opens like the original, with one set of controls and nothing drawn in the file`, async () => {
  const {b, p} = await open(eng, {viewport: {width: 1280, height: 800}}, {...model(4), viewOnly: true}, 'copy-source.html');
  try {
    const state = q => q.evaluate(() => ({icons: ['vslides', 'vexport'].map(id => document.getElementById(id).querySelectorAll('svg').length), pages: vstrip.children.length, dots: vtrack.children.length, thumbs: vgrid.children.length, sheet: vthumbs.hidden, menu: vmenu.hidden, pressed: vslides.getAttribute('aria-pressed'), expanded: vexport.getAttribute('aria-expanded')}));
    const first = await state(p);
    assert.deepEqual(first.icons, [1, 1]);
    await p.click('#vslides'); await p.waitForTimeout(150); await p.click('#vexport');
    const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 20000}), p.click('#vhtml')]);
    const copy = path.join(tmp, eng + '-copy.html'); await dl.saveAs(copy);
    const markup = fs.readFileSync(copy, 'utf8').match(/<div id="viewer"[\s\S]*?<div id="tb"/)[0];
    assert.equal(markup.replace(/ hidden=""/g, ' hidden'), tpl.match(/<div id="viewer"[\s\S]*?<div id="tb"/)[0], 'the viewer markup is saved as the template has it');
    await p.goto(pathToFileURL(copy).href); await p.waitForTimeout(250);
    assert.deepEqual(await state(p), first, 'the copy opens in the same state');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const eng of projects(['chromium', 'webkit']).map(p => p.name ?? p)) live(`view-only (${eng}): a thumbnail lays its text out as the slide does`, async () => {
  const {b, p} = await open(eng, {viewport: {width: 1280, height: 800}}, {...model(4), viewOnly: true}, 'thumb-text.html');
  try {
    await p.click('#vslides'); await p.waitForTimeout(150);
    const styles = root => p.evaluate(root => { const c = getComputedStyle(document.querySelector(root + ' .cv')); return ['textAlign', 'color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform'].map(k => [k, c[k]]); }, root);
    assert.deepEqual(await styles('#vgrid button'), await styles('#vstrip .vpage'));
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('view-only: export and verify still read the slides of a view-only deck', async () => {
  const {execFileSync} = await import('node:child_process');
  const bin = n => fileURLToPath(new URL(`../bin/${n}.mjs`, import.meta.url));
  const f = path.join(tmp, 'tools.html'), shots = path.join(tmp, 'tools-png'), out = path.join(tmp, 'tools-verify');
  fs.writeFileSync(f, create({...model(4), viewOnly: true}).html);
  execFileSync(process.execPath, [bin('export'), f, '--png', '--out', shots], {stdio: 'pipe', timeout: 9e4});
  assert.equal(fs.readdirSync(shots).filter(n => n.endsWith('.png')).length, 4, 'one picture per slide');
  const report = execFileSync(process.execPath, [bin('verify'), f, '--out', out], {encoding: 'utf8', stdio: 'pipe', timeout: 9e4});
  assert.match(report, /VERIFY PASS/);
});

const moving = () => ({w: 960, h: 540, title: 'moving', slides: NAMES.slice(0, 3).map(t => ({els: [{x: 60, y: 80, w: 800, role: 'H1', text: t}, {x: 60, y: 300, w: 300, h: 80, bg: 'var(--accent)', anim: 'fade'}]}))});
const bar = (p, n) => p.evaluate(n => { const d = vstrip.children[n].querySelector('.el.fade'), c = d && getComputedStyle(d); return d ? [c.animationName, c.animationPlayState, +c.opacity] : null; }, n);
const MOTION = [['a view-only deck with a mouse', 'chromium', {viewport: {width: 1280, height: 800}}, true], ['a phone', 'chromium', pw && pw.devices['Pixel 7'], false], ['an iPhone', 'webkit', pw && pw.devices['iPhone 14'], false]].filter(([, e]) => projects([e]).length);

for (const [label, eng, ctx, viewOnly] of MOTION) live(`viewer motion (${label}): a slide's animated rows enter when the slide is entered, and again on the way back`, async () => {
  const {b, p} = await open(eng, ctx, {...moving(), ...(viewOnly ? {viewOnly: true} : {})}, 'motion.html');
  try {
    await p.waitForTimeout(900);
    assert.deepEqual(await bar(p, 0), ['fade', 'running', 1], 'slide 1 has played its entrance');
    assert.deepEqual(await bar(p, 1), ['fade', 'paused', 0], 'slide 2 waits at its first frame');
    const started = n => p.evaluate(n => document.getAnimations().some(a => vstrip.children[n].contains(a.effect.target) && a.animationName === 'fade' && a.playState === 'running'), n);
    const landed = n => p.evaluate(n => new Promise(done => { const pg = vstrip.children[n], tick = () => pg.classList.contains('on') ? done(Math.abs(vstrip.scrollLeft - n * vstrip.clientWidth)) : requestAnimationFrame(tick); tick(); }), n);
    await p.evaluate(() => nav(1));
    assert.equal(await started(1), false, 'the entrance waits while slide 2 slides in');
    assert.ok((await landed(1)) < 2, 'the entrance starts once slide 2 has landed');
    await p.waitForTimeout(1300);
    assert.deepEqual(await bar(p, 1), ['fade', 'running', 1], 'slide 2 has played its entrance');
    assert.deepEqual(await bar(p, 0), ['fade', 'paused', 0], 'slide 1 is back at its first frame once it is off screen');
    await p.evaluate(() => nav(-1));
    assert.equal(await started(0), false, 'the replay waits while slide 1 slides back');
    assert.ok((await landed(0)) < 2, 'going back replays slide 1 once it has landed');
    await p.waitForTimeout(1300);
    assert.deepEqual(await bar(p, 0), ['fade', 'running', 1]);
    await p.evaluate(() => vslides.click());
    assert.equal(await p.evaluate(() => [...vgrid.querySelectorAll('.el')].every(d => getComputedStyle(d).animationName === 'none')), true, 'thumbnails stay still');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

if (projects(['chromium']).length) live('viewer motion: reduced motion shows every row at once', async () => {
  const {b, p} = await open('chromium', {viewport: {width: 1280, height: 800}, reducedMotion: 'reduce'}, {...moving(), viewOnly: true}, 'still.html');
  try {
    assert.deepEqual(await bar(p, 0), ['none', 'running', 1]);
    assert.deepEqual(await bar(p, 1), ['none', 'paused', 1], 'a waiting slide hides nothing');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});
