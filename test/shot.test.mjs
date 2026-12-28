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
const footed = () => ({...model(), styles: {margin: 60}, density: 'reading', master: [{id: 'foot', footer: 1, right: 60, y: 506, w: 'auto', role: 'Label', nowrap: 1, text: 'Landscape · Sep 2026'}], slides: [...model().slides, {layout: 'chart', els: [{slot: 'title', text: 'Tickets climb'}, {slot: 'source', text: 'Source · desk log'}, {slot: 'legend', foot: 'right', text: '● tickets'}]}]});
const page = (name, body, opt = {}) => withProject(pw, name, async ({context}) => {
  const s = http.createServer((q, r) => { r.writeHead(200, {'content-type': 'text/html'}); r.end(create(opt.foot ? footed() : {...model(), ...(opt.pptx && {pptx: true})}).html); }); await new Promise(ok => s.listen(0, '127.0.0.1', ok));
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

live('copy slide: in a window of 900px or less the button leaves, so the toolbar keeps one row (#205)', () => page('chromium', async p => {
  const at = async width => { await p.setViewportSize({width, height: 700}); return p.evaluate(() => [document.getElementById('shot').offsetWidth > 0, document.getElementById('hud').offsetHeight]); };
  const [, row] = await at(1280);
  for (const [width, there] of [[1000, true], [901, true], [900, false], [760, false]]) assert.deepEqual(await at(width), [there, row], `${width}px`);
  await p.evaluate(() => { document.getElementById('pdf').after(document.getElementById('pdf').cloneNode(true)); document.getElementById('update').innerHTML = '<button class="update-btn"><svg></svg><span>Update</span></button>'; });
  for (const width of [1000, 901, 890, 875, 860]) assert.equal((await at(width))[1], row, `${width}px with a PPTX button and an update waiting`);
}));

const said = p => p.waitForFunction(() => !document.getElementById('toast').hidden, null, {timeout: 20000}).then(() => p.textContent('#toast'));

live('copy slide: in the contact sheet it copies the slide you picked, as duplicate and full screen act on it (#205)', () => page('chromium', async p => {
  await p.evaluate(() => { i = 0; sel.clear(); render(); sheetOpen(); }); await p.click('.cell[data-n="1"]');
  await p.click('#shot'); assert.match(await said(p), /^Slide 2 copied/);
}, {grant: true}));

live('copy slide: a clipboard that never answers does not hold the buttons, the picture downloads after two seconds (#205)', () => page('chromium', async p => {
  await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', {value: {write: () => new Promise(() => {})}, configurable: true}); });
  const [d] = await Promise.all([p.waitForEvent('download', {timeout: 30000}), p.click('#shot')]); assert.match(d.suggestedFilename(), /-2\.png$/);
  const [pdf] = await Promise.all([p.waitForEvent('download', {timeout: 30000}), p.click('#pdf')]); assert.match(pdf.suggestedFilename(), /\.pdf$/);
}));

live('copy slide: the picture carries the whole foot line, the legend and the deck name included (#205)', () => page('chromium', async p => {
  const at = await p.evaluate(async () => {
    const styles = root => [...root.querySelectorAll('[data-foot],[data-footer],.num')].map(d => [d.textContent.slice(0, 12), d.style.left, d.style.right, d.style.top]), drawn = [], real = XMLSerializer.prototype.serializeToString;
    i = deck.slides.length - 1; render(); XMLSerializer.prototype.serializeToString = function (node) { if (node.querySelectorAll) drawn.push(styles(node)); return real.call(this, node); };
    await exportPdf(i); XMLSerializer.prototype.serializeToString = real; return {screen: styles(canvas), drawn: drawn.find(d => d.length)};
  });
  assert.ok(at.screen.some(r => r[0].includes('tickets'))); assert.equal(at.drawn.length, at.screen.length);
  at.screen.forEach((r, k) => r.forEach((v, j) => assert.ok(j ? Math.abs((parseFloat(v) || 0) - (parseFloat(at.drawn[k][j]) || 0)) <= 2 : v === at.drawn[k][0], `${r[0]}: ${at.drawn[k]} on the picture, ${r} on screen (its border is 2px)`)));
}, {foot: true}));

live('a file saved while a button counts holds the button at rest (#205)', () => page('chromium', async p => {
  const got = await p.evaluate(async () => {
    const rest = document.getElementById('pdf').querySelector('svg').innerHTML.replace(/ class="[^"]*"/g, ''), done = exportPdf(); await new Promise(r => setTimeout(r));
    const busy = document.getElementById('pdf').hasAttribute('aria-busy'), saved = new DOMParser().parseFromString(fileHtml(), 'text/html'), b = saved.getElementById('pdf'), strays = [...saved.body.children].filter(e => e.style.left === '-99999px').length; URL.createObjectURL = () => 'blob:x'; HTMLAnchorElement.prototype.click = () => {}; await done;
    return {busy, strays, saved: [b.hasAttribute('aria-busy'), b.textContent, b.getAttribute('style'), b.querySelector('svg')?.innerHTML.replace(/ class="[^"]*"/g, '') === rest]};
  });
  assert.deepEqual(got, {busy: true, strays: 0, saved: [false, '', null, true]});
}));

live('a saved copy of a deck that offers PPTX opens with one PPTX button, however often it is saved (#205)', () => page('chromium', async p => {
  for (let n = 0; n < 2; n++) { const html = await p.evaluate(() => fileHtml()); await p.route('**/again.html', r => r.fulfill({contentType: 'text/html; charset=utf-8', body: html})); await p.goto(new URL('/again.html', p.url()).href); await p.waitForSelector('#canvas .el'); assert.equal(await p.locator('[id="pptx"]').count(), 1, `copy ${n + 1}`); await p.unroute('**/again.html'); }
}, {pptx: true}));

live('copy slide: in a frame that may not download, the note promises no file (#205)', () => page('chromium', async p => {
  await p.route('**/frame.html', r => r.fulfill({contentType: 'text/html', body: '<iframe id="deck" sandbox="allow-scripts allow-popups" style="width:1100px;height:700px" src="/deck.html"></iframe>'}));
  await p.goto(new URL('/frame.html', p.url()).href); const fr = await (await p.waitForSelector('#deck')).contentFrame(); await fr.waitForSelector('#canvas .el');
  await fr.click('#shot'); await fr.waitForFunction(() => !document.getElementById('toast').hidden, null, {timeout: 20000});
  assert.equal(await fr.textContent('#toast'), 'Slide 1 sent to your downloads, if the page around this deck allows it');
}));
