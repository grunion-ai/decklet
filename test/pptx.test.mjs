import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {create} from '../bin/create.mjs';
import {validate} from '../bin/validate.mjs';
import {blockOf} from '../lib/edits.mjs';
import {projects} from './helpers/projects.mjs';

let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-pptx-'));
const RED = '#e5484d';
const DRAW = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes draw{to{stroke-dashoffset:0}}.d{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 9s linear forwards}</style><path class="d" pathLength="1" d="M0 20H400" stroke="${RED}" stroke-width="40"/></svg>`;
const GROW = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><style>@keyframes grow{to{transform:scaleX(1)}}.g{transform:scaleX(0);transform-origin:0 0;animation:grow 9s ease-out 2s forwards}</style><rect class="g" width="400" height="40" fill="${RED}"/></svg>`;
const TOKEN = `<svg viewBox="0 0 400 40" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="40" style="fill:var(--accent)"/></svg>`;
const model = () => ({w: 960, h: 540, title: 'Motion: test / deck', slides: [
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'Entry motion', anim: 'rise'}, {x: 60, y: 160, w: 400, h: 40, bg: RED, anim: 'wipe'}, {x: 60, y: 240, w: 400, h: 40, bg: RED, anim: 'pop'}, {x: 60, y: 320, w: 400, h: 40, bg: RED, anim: 'fade'}]},
  {els: [{x: 60, y: 60, w: 800, role: 'H1', text: 'Rows that draw themselves'}, {x: 60, y: 160, w: 400, h: 40, svg: DRAW}, {x: 60, y: 240, w: 400, h: 40, svg: GROW}, {x: 60, y: 320, w: 400, h: 40, svg: TOKEN}]},
]});
const BANDS = [[70, 165, 450, 195], [70, 245, 450, 275], [70, 325, 450, 355]];
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.';

function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), files = {};
  assert.ok(end >= 0, 'no end-of-central-directory record');
  let at = buf.readUInt32LE(end + 16);
  for (let k = buf.readUInt16LE(end + 10); k > 0; k--) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50, 'central directory entry');
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), size = buf.readUInt32LE(at + 20), nl = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nl);
    assert.equal(buf.readUInt32LE(local), 0x04034b50, `${name}: local header`);
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28), raw = buf.subarray(from, from + size);
    files[name] = method ? zlib.inflateRawSync(raw) : raw;
    assert.equal(zlib.crc32(files[name]), crc, `${name}: crc`);
    at += 46 + nl + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return files;
}

function png(buf) {
  assert.equal(buf.toString('latin1', 1, 4), 'PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), bpp = {2: 3, 6: 4}[buf[25]], idat = [];
  assert.equal(buf[24], 8, 'bit depth'); assert.ok(bpp, `colour type ${buf[25]}`); assert.equal(buf[28], 0, 'interlace');
  for (let at = 8; at < buf.length;) { const len = buf.readUInt32BE(at); if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') idat.push(buf.subarray(at + 8, at + 8 + len)); at += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), line = w * bpp, px = Buffer.alloc(h * line), rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (line + 1)], src = y * (line + 1) + 1, to = y * line;
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? px[to + x - bpp] : 0, b = y ? px[to + x - line] : 0, c = y && x >= bpp ? px[to + x - line - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[to + x] = raw[src + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
    }
  }
  for (let k = 0, j = 0; k < px.length; k += bpp) { rgb[j++] = px[k]; rgb[j++] = px[k + 1]; rgb[j++] = px[k + 2]; }
  return {w, h, rgb};
}

function pdfPages(buf) {
  const s = buf.toString('latin1'), pages = [];
  for (const m of s.matchAll(/\/Width (\d+) \/Height (\d+) \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g)) {
    const at = m.index + m[0].length;
    pages.push({w: +m[1], h: +m[2], rgb: zlib.inflateSync(buf.subarray(at, at + +m[3]))});
  }
  return pages;
}

const reddish = ({w, rgb}, [x0, y0, x1, y1], S) => {
  let n = 0;
  for (let y = y0 * S; y < y1 * S; y++) for (let x = x0 * S; x < x1 * S; x++) { const k = (y * w + x) * 3; if (rgb[k] > 200 && rgb[k + 1] < 110 && rgb[k + 2] < 110) n++; }
  return n / ((x1 - x0) * (y1 - y0) * S * S);
};

const open = async (eng, m, name) => {
  const b = await pw[eng].launch(), ctx = await b.newContext({acceptDownloads: true, viewport: {width: 1280, height: 800}}), p = await ctx.newPage();
  p.errs = []; p.on('pageerror', e => p.errs.push(String(e)));
  const f = path.join(tmp, `${eng}-${name}`); fs.writeFileSync(f, create(m, {style: {tokens: {accent: RED}}}).html);
  await p.goto(pathToFileURL(f).href); await p.waitForTimeout(250);
  return {b, p};
};
const press = async (p, sel, file) => {
  const [dl] = await Promise.all([p.waitForEvent('download', {timeout: 3e4}), p.click(sel)]);
  const out = path.join(tmp, file); await dl.saveAs(out);
  return {name: dl.suggestedFilename(), buf: fs.readFileSync(out)};
};

test('pptx: validate takes true or false and refuses anything else', () => {
  const errs = v => validate({...create(model()).deck, pptx: v}).errors.filter(e => /pptx/.test(e));
  assert.deepEqual(errs(true), []); assert.deepEqual(errs(false), []);
  assert.equal(errs('yes').length, 1, 'a string is refused');
  assert.equal(errs(1).length, 1, 'a number is refused');
});

test('pptx: create stamps the option from the model, the option argument and the --pptx flag, and leaves it off otherwise', () => {
  const read = html => blockOf(html, 'DECK').pptx;
  assert.equal(read(create(model()).html), undefined, 'off by default');
  assert.equal(read(create({...model(), pptx: true}).html), true);
  assert.equal(read(create(model(), {pptx: true}).html), true);
  const m = path.join(tmp, 'flag.json'), out = path.join(tmp, 'flag.html'); fs.writeFileSync(m, JSON.stringify(model()));
  execFileSync(process.execPath, [fileURLToPath(new URL('../bin/create.mjs', import.meta.url)), '--model', m, '--out', out, '--pptx'], {stdio: 'pipe'});
  assert.equal(read(fs.readFileSync(out, 'utf8')), true);
});

live('pptx: a deck without the option has no PPTX button in the toolbar or the viewer menu', async () => {
  for (const viewOnly of [false, true]) {
    const {b, p} = await open('chromium', {...model(), viewOnly}, `off-${viewOnly}.html`);
    try { assert.deepEqual(await p.evaluate(() => [!!document.getElementById('pptx'), !!document.getElementById('vpptx')]), [false, false]); assert.deepEqual(p.errs, []); }
    finally { await b.close(); }
  }
});

for (const eng of projects(['chromium', 'webkit']).map(p => p.name ?? p)) live(`pptx (${eng}): the button writes one full-slide picture per slide, fully built, the same pixels as the PDF button`, async () => {
  const {b, p} = await open(eng, {...model(), pptx: true}, 'on.html');
  try {
    assert.equal(await p.getAttribute('#pptx', 'aria-label'), 'Download PPTX');
    const pdf = await press(p, '#pdf', `${eng}.pdf`), file = await press(p, '#pptx', `${eng}.pptx`);
    assert.equal(file.name, 'Motion- test - deck.pptx');
    assert.equal(await p.evaluate(() => document.getElementById('pptx').hasAttribute('aria-busy')), false, 'the button is idle again');
    const z = unzip(file.buf), text = n => z[n].toString('utf8'), types = text('[Content_Types].xml');
    assert.equal(Object.keys(z)[0], '[Content_Types].xml', 'the content types part leads the package');
    for (const part of ['_rels/.rels', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels', 'ppt/theme/theme1.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideMasters/_rels/slideMaster1.xml.rels', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/slideLayouts/_rels/slideLayout1.xml.rels']) assert.ok(z[part], `${part} is in the package`);
    assert.match(types, new RegExp(`PartName="/ppt/presentation.xml" ContentType="${PPTX.replaceAll('.', '\\.')}presentation\\.main\\+xml"`));
    assert.match(text('ppt/presentation.xml'), /<p:sldSz cx="9144000" cy="5143500"\/>/, 'a 960 by 540 deck is a 16:9 PowerPoint page');
    assert.equal((text('ppt/presentation.xml').match(/<p:sldId /g) || []).length, 2);
    for (const [name, data] of Object.entries(z)) if (/\.(xml|rels)$/.test(name)) {
      assert.match(data.toString('utf8'), /^<\?xml version="1\.0" encoding="UTF-8" standalone="yes"\?>/, `${name} opens with the xml declaration`);
      for (const m of data.toString('utf8').matchAll(/Target="([^"]+)"/g)) {
        const target = path.posix.join(path.posix.dirname(name).replace(/_rels$/, ''), m[1]);
        assert.ok(z[target], `${name} points at ${target}, which is not in the package`);
      }
    }
    const pages = pdfPages(pdf.buf);
    assert.equal(pages.length, 2);
    for (const n of [1, 2]) {
      assert.match(types, new RegExp(`PartName="/ppt/slides/slide${n}.xml"`));
      assert.match(text(`ppt/slides/slide${n}.xml`), /<a:off x="0" y="0"\/><a:ext cx="9144000" cy="5143500"\/>/, `slide ${n}: the picture covers the page`);
      assert.match(text(`ppt/slides/_rels/slide${n}.xml.rels`), new RegExp(`Target="\\.\\./media/image${n}\\.png"`));
      const pic = png(z[`ppt/media/image${n}.png`]), page = pages[n - 1], S = pic.w / 960;
      assert.deepEqual([pic.w, pic.h], [2880, 1620], `slide ${n}: three device pixels a model pixel`);
      for (const [k, band] of BANDS.entries()) assert.ok(reddish(pic, band, S) > 0.95, `slide ${n}, row ${k + 1} is not fully drawn`);
      assert.deepEqual([pic.w, pic.h], [page.w, page.h]);
      assert.equal(Buffer.compare(pic.rgb, page.rgb), 0, `slide ${n}: the picture differs from the PDF page`);
    }
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});

live('pptx: a view-only deck offers Download PPTX in the Export menu', async () => {
  const {b, p} = await open('chromium', {...model(), pptx: true, viewOnly: true}, 'view.html');
  try {
    await p.click('#vexport');
    assert.equal((await p.textContent('#vpptx')).trim(), 'Download PPTX');
    const file = await press(p, '#vpptx', 'view.pptx');
    assert.match(file.name, /\.pptx$/);
    assert.equal(Object.keys(unzip(file.buf)).filter(n => /^ppt\/media\/image\d+\.png$/.test(n)).length, 2);
    assert.equal(await p.evaluate(() => vmenu.hidden), true, 'the menu closes on a pick');
    assert.deepEqual(p.errs, []);
  } finally { await b.close(); }
});
