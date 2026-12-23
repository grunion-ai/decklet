// decklet pdf — the agent's PDF is vector, slide-sized, HUD-free and linked (Playwright, skipped when absent).
// bin/pdf.mjs drives the deck's own print pipeline (beforeprint → #print pages) through Chromium's print engine with a
// pixel @page, so text stays text and every href becomes a /Link annotation. The button writes its own raster PDF instead:
// the print dialog ignores a px @page (preferCSSPageSize is headless-only) and letterboxed every slide on a Letter page.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {create} from '../bin/create.mjs';
import {toPdf, inspect} from '../bin/pdf.mjs';
import {withBrowser} from './helpers/browser.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-pdf-'));
const model = () => ({w: 960, h: 540, title: 'pdf', slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Vector text stays text'}, {x: 60, y: 200, w: 300, role: 'Body', text: 'Read the docs', href: 'https://example.com/a'}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Second slide'}, {x: 60, y: 200, w: 300, role: 'Body', text: 'Another link', href: 'https://example.com/b'}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Third slide'}]},
]});
const deck = () => { const f = path.join(tmp, 'pdf.html'); fs.writeFileSync(f, create(model()).html); return f; };

test('inspect counts pages, MediaBox and links from PDF bytes', () => {
  const pdf = '%PDF-1.4\n1 0 obj << /Type /Pages /Kids [2 0 R] >> endobj\n2 0 obj << /Type /Page /MediaBox [0 0 720 405] /Annots [3 0 R] >> endobj\n3 0 obj << /Type /Annot /Subtype /Link >> endobj\n';
  const r = inspect(Buffer.from(pdf, 'latin1'));
  assert.deepEqual(r, {pages: 1, box: [720, 405], links: 1, scale: null});
});

live('bin/pdf.mjs: one vector page per slide at the slide ratio, HUD hidden, links annotated', async () => {
  const out = path.join(tmp, 'out.pdf');
  const r = await toPdf(deck(), out);
  assert.equal(r.pages, 3);
  assert.ok(Math.abs(r.box[0] / r.box[1] - 960 / 540) < 0.005, `ratio ${r.box}`);
  assert.equal(r.links, 2);                                     // the #85 still of slide 1 carries no href, so it adds no annotation
  assert.ok(fs.readFileSync(deck(), 'utf8').includes('<div id="canvas"><noscript>'), 'the deck under test carries the still');
  assert.equal(r.hud, 'none');                                  // computed display of #hud under print media
  const bytes = fs.readFileSync(out, 'latin1');
  assert.match(bytes, /\/Type\s*\/Font/);                        // text is text: at least one embedded font
  assert.doesNotMatch(bytes, /\/Filter\s*\/DCTDecode/);          // and no full-page JPEG
});

live('bin/pdf.mjs refuses a deck whose gate fails', async () => {
  const f = path.join(tmp, 'broken.html');
  const html = create(model()).html.replace(/#wrap,#hud,(#tb,#sheet[^}]*})/, '#wrap,$1'); assert.notEqual(html, create(model()).html);
  fs.writeFileSync(f, html);
  await assert.rejects(toPdf(f, path.join(tmp, 'broken.pdf')), /HUD/);
});

live('the PDF button writes a slide-sized PDF itself and never opens the print dialog', async () => {
  const b = await pw.chromium.launch(); const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await p.goto(pathToFileURL(deck()).href);
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  const out = path.join(tmp, 'button.pdf'); await dl.saveAs(out);
  const r = inspect(fs.readFileSync(out));
  assert.equal(r.pages, 3);
  assert.deepEqual(r.box, [960, 540]);                          // the slide's own size — never Letter, never letterboxed
  assert.equal(await p.evaluate(() => window.__printed), 0);    // the dialog decides paper size and background colour; it is not a route
  assert.match(dl.suggestedFilename(), /\.pdf$/);
  await b.close();
});

const RED = '#e5484d';
const BAR = `<svg viewBox="0 0 400 60" xmlns="http://www.w3.org/2000/svg"><style>@keyframes grow{from{transform:scaleX(0)}}.g{animation:grow 9s linear backwards;transform-origin:0 0}</style><rect class="g" width="400" height="60" fill="${RED}"/></svg>`;
const building = () => ({w: 960, h: 540, title: 'built', slides: [
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'Entry motion', anim: 'rise'}, {x: 60, y: 200, w: 400, h: 60, bg: RED, anim: 'wipe'}, {x: 60, y: 300, w: 400, h: 60, bg: RED, anim: 'pop'}]},
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'A row that builds itself'}, {x: 60, y: 200, w: 400, h: 60, svg: BAR},
    {x: 60, y: 300, w: 400, role: 'H1', html: `<b style="animation:fade 9s linear backwards;color:${RED}">BUILD</b>`}]},
]});
const buildingDeck = () => { const f = path.join(tmp, 'building.html'); fs.writeFileSync(f, create(building()).html); return f; };

function rasterPages(buf) {
  const s = buf.toString('latin1'), pages = [];
  for (const m of s.matchAll(/\/Width (\d+) \/Height (\d+) \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g)) {
    const at = m.index + m[0].length, w = +m[1], h = +m[2];
    pages.push({w, h, rgb: zlib.inflateSync(buf.subarray(at, at + +m[3]))});
  }
  return pages;
}
const reddish = ({w, h, rgb}, [x0, y0, x1, y1], S) => {
  let n = 0;
  for (let y = y0 * S; y < y1 * S; y++) for (let x = x0 * S; x < x1 * S; x++) {
    const i = (y * w + x) * 3; if (rgb[i] > 200 && rgb[i + 1] < 110 && rgb[i + 2] < 110) n++;
  }
  return n / ((x1 - x0) * (y1 - y0) * S * S);
};

live('print draws every slide fully built: no animation runs in #print and self-animating rows show their end state', async () => {
  const b = await pw.chromium.launch(); const p = await b.newPage();
  await p.goto(pathToFileURL(buildingDeck()).href);
  await p.emulateMedia({media: 'print'});
  const r = await p.evaluate(() => {
    dispatchEvent(new Event('beforeprint'));
    const pr = document.getElementById('print'), pg = pr.querySelectorAll('.pg')[1], svg = pg.querySelector('svg'), rect = svg.querySelector('rect');
    return {running: document.getAnimations().filter(a => pr.contains(a.effect && a.effect.target) && a.playState === 'running').length,
      bar: rect.getBoundingClientRect().width / svg.getBoundingClientRect().width,
      mark: +getComputedStyle(pg.querySelector('b')).opacity};
  });
  await b.close();
  assert.equal(r.running, 0, `${r.running} animations still running on the print pages`);
  assert.ok(Math.abs(r.bar - 1) < 0.01, `svg bar printed at ${r.bar} of its width`);
  assert.equal(r.mark, 1, `inline mark printed at opacity ${r.mark}`);
  const out = await toPdf(buildingDeck(), path.join(tmp, 'building.pdf'));
  assert.equal(out.running, 0);
});

live('the PDF button rasterises every slide fully built, never part way through a build', async () => {
  const b = await pw.chromium.launch(); const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.goto(pathToFileURL(buildingDeck()).href);
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  const out = path.join(tmp, 'building-button.pdf'); await dl.saveAs(out); await b.close();
  const pages = rasterPages(fs.readFileSync(out)), S = pages[0].w / 960;
  assert.equal(pages.length, 2);
  assert.ok(reddish(pages[0], [70, 210, 450, 250], S) > 0.95, 'wipe bar on slide 1 is not fully drawn');
  assert.ok(reddish(pages[0], [70, 310, 450, 350], S) > 0.95, 'pop bar on slide 1 is not fully drawn');
  assert.ok(reddish(pages[1], [70, 210, 450, 250], S) > 0.95, 'self-animating svg bar on slide 2 is not fully drawn');
  assert.ok(reddish(pages[1], [60, 300, 300, 360], S) > 0.02, 'self-animating inline mark on slide 2 is missing');
});

const DRAW = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes draw{to{stroke-dashoffset:0}}.d{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 9s linear forwards}</style><path class="d" pathLength="1" d="M0 20H400" stroke="${RED}" stroke-width="40"/></svg>`;
const GROW = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes grow{to{transform:scaleX(1)}}.g{transform:scaleX(0);transform-origin:0 0;animation:grow 9s ease-out 2s forwards}</style><rect class="g" width="400" height="40" fill="${RED}"/></svg>`;
const SHOW = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes show{to{opacity:1}}.s{opacity:0;animation:show 9s both}</style><rect class="s" width="400" height="40" fill="${RED}"/></svg>`;
const SPIN = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes pulse{50%{opacity:.2}}.p{animation:pulse 1s infinite}</style><rect class="p" width="400" height="40" fill="${RED}"/></svg>`;
const holding = () => ({w: 960, h: 540, title: 'holding', slides: [
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'Rows that hold their last frame'},
    {x: 60, y: 160, w: 400, h: 40, svg: DRAW}, {x: 60, y: 240, w: 400, h: 40, svg: GROW}, {x: 60, y: 320, w: 400, h: 40, svg: SHOW}, {x: 60, y: 400, w: 400, h: 40, svg: SPIN}]},
]});
const holdingDeck = () => { const f = path.join(tmp, 'holding.html'); fs.writeFileSync(f, create(holding()).html); return f; };
const BANDS = [[70, 165, 450, 195], [70, 245, 450, 275], [70, 325, 450, 355], [70, 405, 450, 435]];

live('print draws a row that holds its last frame (a stroke drawing itself, a bar growing, a fade from hidden) at that last frame', async () => {
  const b = await pw.chromium.launch(); const p = await b.newPage();
  await p.goto(pathToFileURL(holdingDeck()).href);
  await p.emulateMedia({media: 'print'});
  const r = await p.evaluate(() => {
    dispatchEvent(new Event('beforeprint'));
    const pr = document.getElementById('print'), q = s => pr.querySelector(s);
    return {running: document.getAnimations().filter(a => pr.contains(a.effect && a.effect.target) && a.playState === 'running').length,
      draw: parseFloat(getComputedStyle(q('.d')).strokeDashoffset), grow: q('.g').getBoundingClientRect().width / q('.g').ownerSVGElement.getBoundingClientRect().width,
      show: +getComputedStyle(q('.s')).opacity, pulse: +getComputedStyle(q('.p')).opacity};
  });
  await b.close();
  assert.equal(r.running, 0, `${r.running} animations still running on the print pages`);
  assert.equal(r.draw, 0, `stroke printed with ${r.draw} of its length still hidden`);
  assert.ok(Math.abs(r.grow - 1) < 0.01, `bar printed at ${r.grow} of its width`);
  assert.equal(r.show, 1, `faded row printed at opacity ${r.show}`);
  assert.equal(r.pulse, 1, `looping row printed at opacity ${r.pulse}`);
  const out = await toPdf(holdingDeck(), path.join(tmp, 'holding.pdf'));
  assert.equal(out.running, 0);
});

live('the PDF button rasterises a row that holds its last frame at that last frame', async () => {
  const b = await pw.chromium.launch(); const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.goto(pathToFileURL(holdingDeck()).href);
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  const out = path.join(tmp, 'holding-button.pdf'); await dl.saveAs(out); await b.close();
  const [page] = rasterPages(fs.readFileSync(out)), S = page.w / 960;
  for (const [n, band] of ['drawn stroke', 'grown bar', 'faded-in bar', 'looping bar'].entries()) assert.ok(reddish(page, BANDS[n], S) > 0.95, `${band} is not fully drawn`);
});

const spill = () => ({w: 960, h: 540, title: 'spill', slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Full size'}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'A row past the right edge'}, {x: 850, y: 300, w: 300, h: 4, bg: RED}]},
]});

live('bin/pdf.mjs prints every slide at full size when a row runs past the slide edge', async () => {
  const f = path.join(tmp, 'spill.html'); fs.writeFileSync(f, create(spill()).html);
  const r = await toPdf(f, path.join(tmp, 'spill.pdf'));
  assert.ok(Math.abs(r.scale - 0.75) < 0.005, `slides printed at ${r.scale} pt per px, not 0.75`);
});

const BLUE = `<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="200" fill="#2050ff"/></svg>`;
const stacked = () => ({w: 960, h: 540, title: 'stacked', slides: [
  {els: [{x: 60, y: 60, w: 400, h: 200, svg: BLUE}, {x: 100, y: 100, w: 200, h: 60, bg: RED}, {x: 500, y: 60, w: 300, h: 60, bg: RED}]},
]});

live('the PDF button keeps a row drawn above a picture on top of it', async () => {
  const f = path.join(tmp, 'stacked.html'); fs.writeFileSync(f, create(stacked()).html);
  const b = await pw.chromium.launch(); const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.goto(pathToFileURL(f).href);
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  const out = path.join(tmp, 'stacked.pdf'); await dl.saveAs(out); await b.close();
  const [pg] = rasterPages(fs.readFileSync(out)), S = pg.w / 960;
  assert.ok(reddish(pg, [110, 110, 290, 150], S) > 0.95, 'the red row above the picture was painted under it');
  assert.ok(reddish(pg, [510, 70, 790, 110], S) > 0.95, 'the red row beside the picture is missing');
});

const TOKEN_FILL = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="40" style="fill:var(--accent)"/></svg>`;
const TOKEN_STROKE = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><path d="M0 20H400" fill="none" style="stroke:var(--accent)" stroke-width="40"/></svg>`;
const TOKEN_MIX = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="40" style="fill:color-mix(in srgb, var(--accent) 100%, var(--card))"/></svg>`;
const TOKEN_INK = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="40" fill="currentColor"/></svg>`;
const tokened = () => ({w: 960, h: 540, title: 'tokened', slides: [
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'Pictures painted with the deck colours'},
    {x: 60, y: 160, w: 400, h: 40, svg: TOKEN_FILL}, {x: 60, y: 240, w: 400, h: 40, svg: TOKEN_STROKE}, {x: 60, y: 320, w: 400, h: 40, svg: TOKEN_MIX}, {x: 60, y: 400, w: 400, h: 40, svg: TOKEN_INK, color: 'var(--accent)'}]},
]});

for (const engine of ['chromium', 'webkit']) live(`the PDF button paints an svg row in the deck's token colours (${engine})`, async () => {
  const out = path.join(tmp, `tokened-${engine}.pdf`), f = path.join(tmp, 'tokened.html'); fs.writeFileSync(f, create(tokened(), {style: {tokens: {accent: RED, card: '#101418'}}}).html);
  await withBrowser(pw[engine], async b => {
  const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.goto(pathToFileURL(f).href);
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  await dl.saveAs(out);
  }, {timeout: 6e4});
  const [page] = rasterPages(fs.readFileSync(out)), S = page.w / 960;
  for (const [n, band] of ['token fill', 'token stroke', 'token colour mix', 'row colour'].entries()) assert.ok(reddish(page, BANDS[n], S) > 0.95, `${band} is not painted in the accent colour`);
});

const DARK = `<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="200" fill="#101010"/></svg>`;
const MARK = 'data:image/svg+xml;base64,' + Buffer.from(`<svg viewBox="0 0 80 40" xmlns="http://www.w3.org/2000/svg"><rect width="80" height="40" fill="${RED}"/></svg>`).toString('base64');
const plated = () => ({w: 960, h: 540, title: 'plated', slides: [
  {els: [{x: 60, y: 60, w: 400, h: 200, svg: DARK}, {x: 100, y: 100, h: 40, logo: MARK, plate: 'light'}]},
]});
const darkish = ({w, rgb}, [x0, y0, x1, y1], S) => {
  let n = 0, all = 0;
  for (let y = Math.ceil(y0 * S); y < y1 * S; y++) for (let x = Math.ceil(x0 * S); x < x1 * S; x++) {
    const i = (y * w + x) * 3; all++; if (rgb[i] < 60 && rgb[i + 1] < 60 && rgb[i + 2] < 60) n++;
  }
  return n / all;
};

for (const engine of ['chromium', 'webkit']) live(`the PDF button keeps a logo's plate on top of a picture under it (${engine})`, async () => {
  let box; const out = path.join(tmp, `plated-${engine}.pdf`), f = path.join(tmp, 'plated.html'); fs.writeFileSync(f, create(plated()).html);
  await withBrowser(pw[engine], async b => {
  const p = await b.newPage({viewport: {width: 1280, height: 800}});
  await p.goto(pathToFileURL(f).href);
  box = await p.evaluate(() => {
    const c = document.getElementById('canvas').getBoundingClientRect(), r = document.querySelector('#canvas .lplate').getBoundingClientRect(), k = 960 / c.width;
    return [(r.left - c.left) * k + 4, (r.top - c.top) * k + 4, (r.right - c.left) * k - 4, (r.bottom - c.top) * k - 4];
  });
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click('#pdf')]);
  await dl.saveAs(out);
  }, {timeout: 6e4});
  const [pg] = rasterPages(fs.readFileSync(out)), S = pg.w / 960;
  assert.ok(box[2] - box[0] > 20 && box[3] - box[1] > 10, `plate box ${box} is too small to measure`);
  assert.ok(darkish(pg, box, S) < 0.05, `the picture covers ${Math.round(darkish(pg, box, S) * 100)}% of the logo's plate`);
  assert.ok(darkish(pg, [70, 200, 440, 250], S) > 0.95, 'the picture under the logo is missing');
});
