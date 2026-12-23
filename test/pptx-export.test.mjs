import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {create} from '../bin/create.mjs';
let pw = null; try { pw = await import('playwright'); } catch {}
const live = pw ? test : test.skip;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-pptx-'));
const cli = path.resolve('bin/pptx.mjs');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><circle cx="50" cy="50" r="40" fill="#ff0000"/></svg>';
const model = () => ({w: 960, h: 540, title: 'pptx', counter: 1, slides: [
  {name: 'cover', els: [
    {x: 60, y: 60, w: 800, role: 'H1', text: 'First card'},
    {x: 60, y: 160, w: 300, h: 120, bg: '#123456'},
    {x: 400, y: 160, w: 300, h: 120, bg: '#654321', radius: 12},
    {x: 60, y: 320, w: 200, h: 100, svg: SVG},
    {x: 300, y: 360, h: 3, line: [600, 360], bg: '#abcdef', arrow: 'end'},
  ]},
  {name: 'close', els: [
    {x: 60, y: 80, w: 800, role: 'Label', align: 'center', text: 'Second card'},
    {x: 60, y: 200, w: 200, role: 'Body', text: 'A sentence long enough to wrap onto a second rendered line.'},
  ]},
]});
const deck = () => { const f = path.join(tmp, 'deck.html'); fs.writeFileSync(f, create(model(), {}).html); return f; };

const unzip = buf => {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'zip end record');
  const count = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16); const files = {};
  for (let n = 0; n < count; n++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50, 'central directory entry');
    const method = buf.readUInt16LE(at + 10), crc = buf.readUInt32LE(at + 16), csize = buf.readUInt32LE(at + 20), nlen = buf.readUInt16LE(at + 28), xlen = buf.readUInt16LE(at + 30), clen = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize), data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    assert.equal(zlib.crc32(data), crc, `crc of ${name}`);
    files[name] = data; at += 46 + nlen + xlen + clen;
  }
  return files;
};
const slidesOf = files => Object.keys(files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort();

live('editable mode writes one slide per deck slide at 16:9 with text, shapes and a picture for the svg row', async () => {
  const {toPptx} = await import('../bin/pptx.mjs');
  const out = path.join(tmp, 'editable.pptx');
  const r = await toPptx(deck(), out);
  assert.equal(r.slides, 2);
  const files = unzip(fs.readFileSync(out));
  assert.equal(slidesOf(files).length, 2);
  const pres = files['ppt/presentation.xml'].toString();
  assert.equal((pres.match(/<p:sldId /g) || []).length, 2);
  const [, cx, cy] = pres.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  assert.equal(+cx * 9, +cy * 16);
  assert.equal(+cx, 960 * 9525);
  const one = files['ppt/slides/slide1.xml'].toString(), two = files['ppt/slides/slide2.xml'].toString();
  assert.match(one, /<a:t>First card<\/a:t>/);
  assert.match(two, /<a:t>Second card<\/a:t>/);
  assert.match(two, /algn="ctr"/);
  assert.match(two, /cap="all"/);
  const shape = text => two.split('<p:sp>').find(x => x.includes(text));
  const width = xml => +xml.match(/<a:ext cx="(\d+)"/)[1];
  assert.equal(width(shape('Second card')), 800 * 9525);
  assert.match(shape('A sentence long'), /<a:br>/);
  assert.match(shape('A sentence long'), /wrap="none"/);
  assert.ok(width(shape('A sentence long')) > 200 * 9525, 'a row whose text fills its box gets slack on the free side');
  assert.match(one, /<a:bodyPr[^>]*lIns="0"[^>]*tIns="0"[^>]*rIns="0"[^>]*bIns="0"/);
  assert.match(one, /prst="rect"[\s\S]*?<a:srgbClr val="123456"\/>/);
  assert.match(one, /prst="roundRect"[\s\S]*?<a:srgbClr val="654321"\/>/);
  assert.match(one, /prst="line"[\s\S]*?<a:srgbClr val="ABCDEF"\/>[\s\S]*?<a:tailEnd type="triangle"/);
  assert.equal((one.match(/<p:pic>/g) || []).length, 1);
  assert.match(one, /<p:bg>[\s\S]*<a:srgbClr val="[0-9A-F]{6}"\/>/);
  const rels = files['ppt/slides/_rels/slide1.xml.rels'].toString();
  const [, target] = rels.match(/Target="\.\.\/media\/([^"]+\.png)"/);
  assert.equal(files[`ppt/media/${target}`].toString('latin1', 1, 4), 'PNG');
  assert.ok(one.indexOf('First card') < one.indexOf('123456') && one.indexOf('123456') < one.indexOf('<p:pic>'), 'z-order follows row order');
  assert.match(files['[Content_Types].xml'].toString(), /presentationml\.presentation\.main\+xml/);
});

live('--pictures writes one full-slide picture per slide and no text runs', async () => {
  const {toPptx} = await import('../bin/pptx.mjs');
  const out = path.join(tmp, 'pictures.pptx');
  const r = await toPptx(deck(), out, {pictures: true});
  assert.equal(r.slides, 2);
  const files = unzip(fs.readFileSync(out));
  for (const n of slidesOf(files)) {
    const xml = files[n].toString();
    assert.equal((xml.match(/<p:pic>/g) || []).length, 1, n);
    assert.doesNotMatch(xml, /<a:t>/);
    assert.match(xml, /<a:ext cx="9144000" cy="5143500"\/>/);
  }
  const media = Object.keys(files).filter(n => n.startsWith('ppt/media/'));
  assert.equal(media.length, 2);
  for (const n of media) assert.deepEqual([files[n].readUInt32BE(16), files[n].readUInt32BE(20)], [2880, 1620], n);
});

live('the CLI prints a PASS line and writes the file', () => {
  const out = path.join(tmp, 'cli.pptx');
  const r = spawnSync(process.execPath, [cli, deck(), out, '--pictures'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^PASS .*cli\.pptx · 2 slides/m);
  assert.ok(fs.existsSync(out));
});

test('a missing deck exits 1 with the usage line', () => {
  const r = spawnSync(process.execPath, [cli, path.join(tmp, 'nope.html'), path.join(tmp, 'nope.pptx')], {encoding: 'utf8'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /usage: node bin\/pptx\.mjs deck\.html out\.pptx \[--pictures\]/);
});
