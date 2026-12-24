import assert from 'node:assert/strict';
import {projects} from './helpers/projects.mjs';
import {pw, live, model, open, onDevice, at, rest, box, tapStrip} from './helpers/viewer.mjs';

const SCREENS = projects(['chromium', 'webkit', 'firefox']).flatMap(eng => [[eng, 'desktop', {viewport: {width: 1280, height: 800}}], [eng, 'phone', eng === 'firefox' || !pw ? {viewport: {width: 390, height: 844}} : pw.devices[eng === 'webkit' ? 'iPhone 14' : 'Pixel 7']]]);
const readOnly = (n = 12) => ({...model(n), viewOnly: true});
const watch = p => p.evaluate(() => {
  window.seen = [];
  const x = e => new DOMMatrix(getComputedStyle(e).transform).e;
  const tick = () => { seen.push([[...vtrack.children].findIndex(b => b.classList.contains('on')), Math.round((x(vmark) - x(vtrack)) / 14 * 1000) / 1000, Math.round(x(vtrack) * 10) / 10]); window.watching = requestAnimationFrame(tick); };
  tick();
});
const watched = async (p, want) => { await rest(p, want); await p.waitForFunction(w => Math.abs(new DOMMatrix(getComputedStyle(vmark).transform).e - new DOMMatrix(getComputedStyle(vtrack).transform).e - w * 14) < .01, want, {timeout: 5000}); return p.evaluate(() => { cancelAnimationFrame(watching); return seen; }); };
const runs = (s, k) => s.map(r => r[k]).filter((v, j, a) => !j || v !== a[j - 1]);
const oneWay = (s, k, d) => runs(s, k).every((v, j, a) => !j || (v - a[j - 1]) * d > 0);
const click = async (p, f) => { const r = await box(p, '#vstrip'); await p.mouse.click(r.x + r.w * f, r.y + r.h * .3); };

for (const [eng, size, ctx] of SCREENS) live(`viewer dots (${eng}, ${size}): each change moves the lit dot once and the marker one way, by key, click and dot, slow or fast`, async () => {
  const {b, p} = await open(eng, ctx, readOnly(), `dots-${size}.html`);
  try {
    const check = async (name, act, want, dir, lit) => {
      await watch(p); await act(); const s = await watched(p, want);
      assert.ok(oneWay(s, 0, dir), `${name}: the lit dot never goes back: ${runs(s, 0)}`);
      assert.ok(oneWay(s, 1, dir), `${name}: the marker never goes back: ${runs(s, 1)}`);
      assert.ok(oneWay(s, 2, -dir), `${name}: the row of dots never goes back: ${runs(s, 2)}`);
      assert.ok(runs(s, 1).filter(v => v % 1).length >= 3, `${name}: the marker glides: ${runs(s, 1)}`);
      if (lit) assert.deepEqual(runs(s, 0), lit, `${name}: the lit dots in order`);
    };
    await check('key', () => p.keyboard.press('ArrowRight'), 1, 1, [0, 1]);
    await check('click', () => click(p, .9), 2, 1, [1, 2]);
    await check('five quick keys', async () => { for (let k = 0; k < 5; k++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(80); } }, 7, 1);
    await check('three quick clicks', async () => { for (let k = 0; k < 3; k++) { await click(p, .1); await p.waitForTimeout(80); } }, 4, -1);
    await check('a dot', () => p.click('#vtrack button:nth-child(3)'), 2, -1, [4, 2]);
    assert.deepEqual(await p.evaluate(() => [...vtrack.children].map(x => x.getAttribute('aria-current')).filter(Boolean).concat(vtrack.children[2].getAttribute('aria-current'))), ['true', 'true'], 'one dot is announced as current');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const [eng, size, ctx] of SCREENS) live(`viewer dots (${eng}, ${size}): right then left at once ends where it started`, async () => {
  const {b, p} = await open(eng, ctx, readOnly(), `back-${size}.html`);
  try {
    for (const gap of [0, 25, 130]) {
      await p.keyboard.press('ArrowRight'); if (gap) await p.waitForTimeout(gap); await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(900);
      assert.deepEqual([...await rest(p, 0), await p.evaluate(() => vstrip.scrollLeft <= 1)], [0, 0, true], `${gap} ms apart`);
    }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const [eng, size, ctx] of SCREENS) live(`viewer dots (${eng}, ${size}): reduced motion moves the marker without a glide`, async () => {
  const {b, p} = await open(eng, {...ctx, reducedMotion: 'reduce'}, readOnly(), `calm-${size}.html`);
  try {
    await watch(p); await p.keyboard.press('ArrowRight'); const s = await watched(p, 1);
    assert.deepEqual([runs(s, 0), runs(s, 1)], [[0, 1], [0, 1]]);
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

if (projects(['chromium']).length) live('viewer dots (chromium, phone): the marker follows a finger, holds under a resting finger and returns with a short drag', async () => {
  const {b, ctx, p} = await onDevice('chromium', 'Pixel 7', readOnly(), 'finger.html');
  try {
    const cdp = await ctx.newCDPSession(p), r = await box(p, '#vstrip'), y = r.y + r.h * .3;
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x, y}]});
    const mark = () => p.evaluate(() => (new DOMMatrix(getComputedStyle(vmark).transform).e - new DOMMatrix(getComputedStyle(vtrack).transform).e) / 14);
    await watch(p); await touch('touchStart', r.w * .8);
    for (let k = 1; k <= 12; k++) { await touch('touchMove', r.w * (.8 - .3 * k / 12)); await p.waitForTimeout(16); }
    await p.waitForTimeout(500);
    const held = await mark(); assert.ok(held > .1 && held < .45, 'part of the way under a resting finger: ' + held);
    for (let k = 1; k <= 12; k++) { await touch('touchMove', r.w * (.5 - .3 * k / 12)); await p.waitForTimeout(16); }
    await touch('touchEnd');
    const s = await watched(p, 1);
    assert.ok(oneWay(s, 0, 1) && oneWay(s, 1, 1), 'one way to slide 2: ' + runs(s, 1));
    await touch('touchStart', r.w * .7);
    for (let k = 1; k <= 12; k++) { await touch('touchMove', r.w * (.7 - .2 * k / 12)); await p.waitForTimeout(16); }
    await touch('touchEnd'); await p.waitForTimeout(900);
    assert.deepEqual([await at(p), Math.round(await mark() * 100) / 100], [[1, 1], 1], 'a short drag springs back, marker too');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

const NOFULL = () => { for (const k of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen', 'mozRequestFullScreen']) for (const c of [Element, HTMLElement]) Object.defineProperty(c.prototype, k, {value: undefined, configurable: true}); };
const REFUSED = () => { Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('refused')); };
const SILENT = () => { Element.prototype.requestFullscreen = () => new Promise(() => {}); };
const big = p => p.evaluate(() => { const f = vstrip.children[i].firstChild.getBoundingClientRect(), r = v => Math.round(v), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight; return {full: viewer.classList.contains('full'), present: document.body.classList.contains('present'), fills: Math.abs(f.width - vw) < 2 || Math.abs(f.height - vh) < 2, on: f.left >= -1 && f.top >= -1 && r(f.right) <= vw + 1 && r(f.bottom) <= vh + 1, name: vfs.getAttribute('aria-label')}; });
const BIG = {full: true, present: false, fills: true, on: true, name: 'Exit full screen'}, SMALL = {full: false, present: false, fills: false, on: true, name: 'Full screen'};
const press = async (p, s) => { await p.mouse.move(100, 100); await p.mouse.move(120, 120); await p.click(s); };
const until = (p, on) => p.waitForFunction(on => viewer.classList.contains('full') === on, on, {timeout: 5000}).then(() => p.waitForTimeout(250));

const DOORS = [['the browser grants it', null], ['no page full screen, as on an iPhone', NOFULL], ['the browser refuses', REFUSED], ['the browser never answers', SILENT]];
for (const [eng, size, ctx] of SCREENS) for (const [door, init] of size === 'desktop' ? DOORS : DOORS.slice(0, 2)) live(`viewer full screen (${eng}, ${size}), ${door}: the button and F enter and exit, the slide fills the screen, pages still turn`, async () => {
  const {b, p} = await open(eng, ctx, readOnly(4), `full-${size}.html`);
  try {
    if (init) { await p.addInitScript(init); await p.reload(); await p.waitForTimeout(250); }
    await p.keyboard.press('ArrowRight'); await rest(p, 1);
    const before = await big(p); assert.deepEqual({...before, fills: false}, SMALL);
    await p.click('#vfs'); await until(p, true);
    assert.deepEqual(await big(p), BIG, 'the button enters');
    if (init) assert.equal(await p.evaluate(() => !!document.fullscreenElement), false);
    assert.deepEqual(await at(p), [1, 1], 'on the same slide');
    await p.keyboard.press(' '); assert.deepEqual(await rest(p, 2), [2, 2], 'the space bar turns the page after a click on the button');
    await press(p, '#vfs'); await until(p, false);
    assert.deepEqual({...await big(p), fills: false}, SMALL, 'the button exits');
    assert.deepEqual(await at(p), [2, 2], 'still on slide 3');
    await p.keyboard.press('f'); await until(p, true); assert.deepEqual(await big(p), BIG, 'F enters');
    await p.keyboard.press('Escape'); await until(p, false);
    await p.focus('#vfs'); await p.keyboard.press(' '); await until(p, true);
    assert.deepEqual(await at(p), [2, 2], 'the space bar on the focused button presses it and turns no page');
    await p.keyboard.press('f'); await until(p, false);
    await p.keyboard.press('Control+f'); await p.waitForTimeout(500);
    assert.equal((await big(p)).full, false, 'the find key is left alone');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

for (const [eng, size, ctx] of SCREENS) live(`viewer full screen (${eng}, ${size}): the controls hide when nothing happens and come back`, async () => {
  const {b, p} = await open(eng, ctx, readOnly(4), `idle-${size}.html`);
  try {
    const seen = () => p.evaluate(() => [vdock, $('vdots')].map(e => +getComputedStyle(e).opacity)), hidden = () => p.waitForFunction(() => getComputedStyle(vdock).opacity === '0', null, {timeout: 6000}), back = () => p.waitForFunction(() => getComputedStyle(vdock).opacity === '1', null, {timeout: 2000});
    await p.click('#vfs'); await until(p, true); await p.mouse.move(200, 200); assert.deepEqual(await seen(), [1, 1]);
    const r = await p.evaluate(() => [vdock.getBoundingClientRect(), $('vdots').getBoundingClientRect()].every(r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight)); assert.ok(r, 'on screen');
    await hidden();
    await p.keyboard.press('ArrowRight'); await rest(p, 1); assert.deepEqual(await seen(), [0, 0], 'a page turn leaves them hidden');
    if (ctx.hasTouch) { await tapStrip(p, .5); await back(); await tapStrip(p, .5); await hidden(); await tapStrip(p, .5); await back(); }
    else { await p.mouse.move(300, 260); await back(); }
    await hidden(); await p.keyboard.press('Tab'); await back();
    await press(p, '#vslides'); await p.waitForTimeout(3000); assert.deepEqual(await seen(), [1, 1], 'they stay while the thumbnails are open');
    await p.click('#vslides'); await press(p, '#vfs'); await until(p, false); await p.waitForTimeout(2800); assert.deepEqual(await seen(), [1, 1], 'and stay once full screen ends');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});
