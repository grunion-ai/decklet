import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {create} from '../bin/create.mjs';
import {projects, withProject} from './helpers/projects.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const model = () => ({w: 960, h: 540, title: 'Q3: plan', tokens: {'--card': '#ffffff', '--bg': '#ffffff'}, slides: [
  {els: [{x: 60, y: 60, w: 400, role: 'H1', text: 'One'}]},
  {bg: '#ffffff', els: [{x: 100, y: 100, w: 200, h: 100, bg: '#ff0000'}, {x: 500, y: 300, w: 100, h: 100, svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#0000ff"/></svg>'}]}]});
const page = (name, body, opt = {}) => withProject(pw, name, async ({context}) => {
  const s = http.createServer((q, r) => { r.writeHead(200, {'content-type': 'text/html'}); r.end(create({...model(), ...(opt.pptx && {pptx: true})}).html); }); await new Promise(ok => s.listen(0, '127.0.0.1', ok));
  try {
    const origin = `http://127.0.0.1:${s.address().port}`, c = await context({acceptDownloads: true, viewport: {width: 1280, height: 800}}); if (opt.grant) await c.grantPermissions(['clipboard-read', 'clipboard-write'], {origin});
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e))); await p.goto(origin + '/deck.html'); await p.waitForSelector('#canvas .el');
    await p.keyboard.press('ArrowRight'); await p.click('#snap'); await p.evaluate(() => { sel.add(0); render(); });
    await body(p); assert.deepEqual(errs, []);
  } finally { s.closeAllConnections(); s.close(); }
});
const look = (p, b64) => p.evaluate(async b64 => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
  const px = (x, y) => [...g.getImageData(x * 2, y * 2, 1, 1).data].slice(0, 3).join(); return {size: [c.width, c.height], box: px(200, 150), edge: px(97, 97), svg: px(550, 350), empty: px(800, 100), foot: px(480, 530)}; }, b64);
const WANT = {size: [1920, 1080], box: '255,0,0', edge: '255,255,255', svg: '0,0,255', empty: '255,255,255', foot: '255,255,255'};

live('copy slide: the clipboard holds the slide you are on as a PNG at twice its size, with no handle or toolbar in it (#205)', () => page('chromium', async p => {
  await p.click('#shot'); await p.waitForFunction(() => !document.getElementById('toast').hidden, null, {timeout: 20000});
  assert.equal(await p.textContent('#toast'), 'Slide 2 copied as a picture, 1920 × 1080');
  const b64 = await p.evaluate(async () => { const [it] = await navigator.clipboard.read(), b = await it.getType('image/png'); return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer()))); });
  assert.deepEqual(await look(p, b64), WANT);
  assert.equal(await p.evaluate(() => document.getElementById('shot').hasAttribute('aria-busy')), false, 'the button is itself again');
}, {grant: true}));

for (const name of projects().filter(n => n !== 'embedded')) live(`copy slide (${name}): where the clipboard refuses, the same picture downloads under the deck's name (#205)`, () => page(name, async p => {
  await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: {write: async () => { throw new DOMException('no', 'NotAllowedError'); }}, configurable: true}); });
  const [d] = await Promise.all([p.waitForEvent('download', {timeout: 30000}), p.click('#shot')]);
  assert.match(d.suggestedFilename(), /^Q3-[ _]plan-2\.png$/);
  assert.equal(await p.textContent('#toast'), 'Slide 2 saved as a picture, 1920 × 1080');
  const got = await look(p, fs.readFileSync(await d.path()).toString('base64')); assert.deepEqual(got.size, WANT.size);
  if (name === 'chromium') assert.deepEqual(got, WANT); else assert.notEqual(got.box, got.empty, 'the picture shows the slide');
}));

for (const id of ['shot', 'pdf', 'pptx']) live(`#${id}: a second press while it draws changes nothing, one file lands and the icon comes back (#205)`, () => page('chromium', async p => {
  await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true}); });
  const files = []; p.on('download', d => files.push(d.suggestedFilename()));
  await Promise.all([p.waitForEvent('download', {timeout: 30000}), p.$eval('#' + id, b => { b.click(); b.click(); })]);
  await p.waitForTimeout(1500);
  assert.equal(files.length, 1, files.join(' ')); assert.deepEqual(await p.$eval('#' + id, b => [b.textContent, b.querySelectorAll('svg').length]), ['', 1]);
  await p.waitForFunction(id => !document.querySelector(`#${id} .animate`), id, {timeout: 5000});
}, {pptx: true}));

live('copy slide: in a window under 850px the button leaves, so the toolbar keeps one row (#205)', () => page('chromium', async p => {
  const at = async width => { await p.setViewportSize({width, height: 700}); return p.evaluate(() => [document.getElementById('shot').offsetWidth > 0, document.getElementById('hud').offsetHeight]); };
  const [, row] = await at(1280);
  for (const [width, there] of [[1000, true], [860, true], [840, false], [760, false]]) assert.deepEqual(await at(width), [there, row], `${width}px`);
}));
