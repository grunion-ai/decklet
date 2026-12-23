import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {create} from '../bin/create.mjs';
import {engineVersion, renew} from '../lib/update/engine.mjs';
import {spawn} from 'node:child_process';
import {serve} from '../bin/serve.mjs';
import {blockOf, putBlock} from '../lib/edits.mjs';
import {engineOf} from '../lib/bug.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-update-'));
const model = () => ({w: 960, h: 540, title: 'update', slides: [{els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'One'}]}, {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two </script> kept'}]}]});
const style = {tokens: {bg: '#101820', accent: '#ff8800'}};
const edited = () => putBlock(create(model(), {style}).html, 'LOG', [{t: '2026-12-01T00:00:00Z', s: 'a', r: 'b', key: 'text', from: 'x', to: 'y', rev: 'r1'}]);
const aged = html => html.replace(/\/\*ENGINE\*\/'[^']*'/, "/*ENGINE*/'0.1.0'").replace(/\/\*UPDATE\*\/[\s\S]*?\/\*\/UPDATE\*\//, '/*UPDATE*//*/UPDATE*/').replace('#hud .spacer{flex:1}', '#hud .spacer{flex:2}');
let n = 0;
const onDisk = html => { const d = path.join(tmp, 'd' + ++n); fs.mkdirSync(d); const f = path.join(d, 'deck.html'); fs.writeFileSync(f, html); return f; };
const saved = f => { const d = path.join(path.dirname(f), '.decklet-history'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };

test('update engine: an editable deck carries the shared files byte for byte, and a view-only deck carries none of them', () => {
  const html = create(model()).html, closed = create(model(), {viewOnly: true}).html;
  for (const f of ['rules.js', 'button.js', 'button.css']) {
    const src = read('lib/update/' + f).trim();
    assert.ok(html.includes(src), f + ' rides in the deck'); assert.ok(!closed.includes(src), f + ' stays out of a view-only deck');
  }
  assert.match(closed, /\/\*UPDATE\*\/\/\*\/UPDATE\*\//); assert.match(closed, /\/\*UPDATECSS\*\/\/\*\/UPDATECSS\*\//);
  assert.match(read('template.html'), /\/\*UPDATE\*\/\/\*\/UPDATE\*\//, 'the template holds the empty marker, so the files have one source');
});

test('update engine: renew puts the same deck on this engine, with its look, model, edits, key and flagged words untouched', () => {
  const now = edited(), old = aged(now);
  assert.notEqual(old, now); assert.equal(engineOf(old), '0.1.0');
  const next = renew(old);
  assert.equal(next, now, 'byte for byte the file this engine would have written');
  assert.deepEqual(blockOf(next, 'DECK'), blockOf(old, 'DECK')); assert.deepEqual(blockOf(next, 'LOG'), blockOf(old, 'LOG'));
  assert.match(next, /--accent:#ff8800/); assert.equal(engineOf(next), engineVersion());
});

test('update engine: a view-only deck stays without the button when it is renewed', () => {
  const closed = create(model(), {viewOnly: true}).html;
  assert.equal(renew(aged(closed)), closed);
});

test('update engine: a deck from before the look or the key was marked is refused, never renewed without them', () => {
  for (const mark of ['TOKENS', 'KEY']) {
    const old = aged(edited()).replace(new RegExp(`/\\*/?${mark}\\*/`, 'g'), '');
    assert.throws(() => renew(old), new RegExp(`no ${mark} marker`));
  }
  const early = aged(edited()).replace(/=\/\*LOG\*\/[\s\S]*?\/\*\/LOG\*\//, '=[]').replace(/=\/\*SPELL\*\/[\s\S]*?\/\*\/SPELL\*\//, '={}');
  assert.deepEqual([blockOf(renew(early), 'LOG'), blockOf(renew(early), 'DECK')], [[], blockOf(early, 'DECK')], 'a deck from before the edit log starts an empty one');
});

test('update route: the probe names the engine this server would install', async () => {
  const s = await serve(onDisk(edited()), {spell: false});
  try {
    const j = await (await fetch(s.url + '__decklet', {headers: {'x-decklet-token': s.token}})).json();
    assert.equal(j.engine, engineVersion());
  } finally { await s.close(); }
});

test('update route: it renews an older deck once, keeps the file it replaced, and refuses strangers, stale pages and a deck an agent holds', async () => {
  const old = aged(edited()), f = onDisk(old), rev = blockOf(old, 'DECK').rev, s = await serve(f, {spell: false});
  const post = (p, headers = {}, body) => fetch(s.url + '__decklet/' + p, {method: 'POST', headers: {'x-decklet-token': s.token, 'content-type': 'application/json', ...headers}, body: body && JSON.stringify(body)});
  try {
    assert.equal((await post('update', {'x-decklet-token': 'nope', 'if-match': rev})).status, 403);
    const stale = await post('update', {'if-match': 'older'}); assert.deepEqual([stale.status, (await stale.json()).rev], [412, rev]);
    await post('checkout', {}, {by: 'Claude'}); assert.equal((await post('update', {'if-match': rev})).status, 423); await post('checkin', {}, {});
    assert.equal(fs.readFileSync(f, 'utf8'), old, 'nothing refused has touched the file'); assert.deepEqual(saved(f), []);
    const ok = await post('update', {'if-match': rev}); assert.deepEqual([ok.status, await ok.json()], [200, {ok: true, rev, engine: engineVersion()}]);
    assert.equal(fs.readFileSync(f, 'utf8'), edited()); assert.equal(saved(f).length, 1);
    assert.equal(fs.readFileSync(path.join(path.dirname(f), '.decklet-history', saved(f)[0]), 'utf8'), old);
    assert.equal((await post('update', {'if-match': rev})).status, 200); assert.equal(saved(f).length, 1, 'a second press writes nothing');
  } finally { await s.close(); }
});

test('update route: two pages pressing together get one renewal', async () => {
  const old = aged(edited()), f = onDisk(old), rev = blockOf(old, 'DECK').rev, s = await serve(f, {spell: false});
  try {
    const press = () => fetch(s.url + '__decklet/update', {method: 'POST', headers: {'x-decklet-token': s.token, 'if-match': rev}});
    assert.deepEqual((await Promise.all([press(), press()])).map(r => r.status), [200, 200]);
    assert.equal(saved(f).length, 1); assert.equal(fs.readFileSync(f, 'utf8'), edited());
  } finally { await s.close(); }
});

test('update route: a file it cannot renew stays as it was', async () => {
  const broken = '<html><head></head><body>const ENGINE=/*ENGINE*/\'0.1.0\'/*/ENGINE*/</body></html>', f = onDisk(broken), s = await serve(f, {spell: false});
  try {
    const r = await fetch(s.url + '__decklet/update', {method: 'POST', headers: {'x-decklet-token': s.token, 'if-match': ''}});
    assert.equal(r.status, 500); assert.equal(fs.readFileSync(f, 'utf8'), broken); assert.deepEqual(saved(f), []);
  } finally { await s.close(); }
});

test('update route: a server whose own files were replaced under it keeps serving, and the deck stays as it was', async () => {
  const home = path.join(tmp, 'installed'), old = aged(edited()), f = onDisk(old), rev = blockOf(old, 'DECK').rev;
  for (const d of ['bin', 'lib', 'template.html', 'package.json']) fs.cpSync(path.join(root, d), path.join(home, d), {recursive: true});
  const child = spawn(process.execPath, [path.join(home, 'bin', 'serve.mjs'), f], {stdio: ['ignore', 'pipe', 'ignore']});
  try {
    const url = await new Promise(ok => { let out = ''; child.stdout.on('data', c => { out += c; if (out.includes('\n')) ok(out.trim()); }); });
    const {token} = JSON.parse(fs.readFileSync(path.join(path.dirname(f), '.decklet-host.json'), 'utf8'));
    const ask = (p, o = {}) => fetch(url + p, {...o, headers: {'x-decklet-token': token, 'if-match': rev}});
    fs.rmSync(home, {recursive: true});
    assert.equal((await (await ask('__decklet')).json()).engine, engineVersion(), 'the version it started with');
    assert.equal((await ask('__decklet/update', {method: 'POST'})).status, 500);
    assert.deepEqual([fs.readFileSync(f, 'utf8'), (await ask('__decklet')).status], [old, 200]);
  } finally { child.kill(); }
});

test('update engine: a deck whose text names the markers of its own file comes back whole, or is refused', () => {
  const said = text => { const html = create(model(), {style}).html, deck = blockOf(html, 'DECK'); deck.slides[0].els[0].text = text; return aged(putBlock(html, 'DECK', deck)); };
  for (const text of ['Edits live in the /*LOG*/ block', '/*SPELL*/ and /*LOG*/', '/*TOKENS*/ first', '/*KEY*/ here', '/*KEY*/x/*/KEY*/', "NS=/*KEY*/'x'/*/KEY*/"]) {
    const old = said(text), next = renew(old);
    assert.deepEqual([blockOf(next, 'DECK'), next.match(/NS=\/\*KEY\*\/('decklet:[^']*')/)?.[1]], [blockOf(old, 'DECK'), old.match(/NS=\/\*KEY\*\/('decklet:[^']*')/)?.[1]], text);
    assert.match(next, /--accent:#ff8800/, text);
  }
  const both = said('/*LOG*/[1]/*/LOG*/'); let next = null; try { next = renew(both); } catch {}
  if (next) assert.deepEqual(blockOf(next, 'DECK'), blockOf(both, 'DECK'));
});

const installed = name => { const home = path.join(tmp, name); for (const d of ['bin', 'lib', 'template.html', 'package.json']) fs.cpSync(path.join(root, d), path.join(home, d), {recursive: true}); return home; };
async function started(home, f) {
  const child = spawn(process.execPath, [path.join(home, 'bin', 'serve.mjs'), f], {stdio: ['ignore', 'pipe', 'ignore']});
  const url = await new Promise(ok => { let out = ''; child.stdout.on('data', c => { out += c; if (out.includes('\n')) ok(out.trim()); }); });
  const {token} = JSON.parse(fs.readFileSync(path.join(path.dirname(f), '.decklet-host.json'), 'utf8')), rev = blockOf(fs.readFileSync(f, 'utf8'), 'DECK').rev;
  return {stop: () => child.kill(), ask: (p, o = {}) => fetch(url + p, {...o, headers: {'x-decklet-token': token, 'if-match': rev, ...o.headers}})};
}

test('update route: a server that was running before an install renews the deck with the installed code', async () => {
  const home = installed('replaced'), f = onDisk(aged(edited())), s = await started(home, f);
  try {
    const at = path.join(home, 'lib', 'update', 'engine.mjs'), src = fs.readFileSync(at, 'utf8');
    fs.writeFileSync(at, src.replace(/stillIn\(html, deck\)/, "stillIn(html, deck).replace('<body', '<body data-step=\"new\"')"));
    assert.equal((await s.ask('__decklet/update', {method: 'POST'})).status, 200);
    assert.match(fs.readFileSync(f, 'utf8'), /<body data-step="new"/);
  } finally { s.stop(); }
});

test('update route: a refusal says why, in words the button can show', async () => {
  const home = installed('gone'), old = aged(edited()), f = onDisk(old), s = await started(home, f);
  try {
    fs.rmSync(home, {recursive: true});
    const r = await s.ask('__decklet/update', {method: 'POST'});
    assert.deepEqual([r.status, (await r.json()).reason], [500, 'decklet’s files moved. Restart the deck server.']);
    assert.equal(fs.readFileSync(f, 'utf8'), old);
  } finally { s.stop(); }
});

test('serve: a missing deck, a malformed key and a save it cannot write answer an error, and the server lives', async () => {
  const f = onDisk(edited()), s = await started(root, f), away = f + '.away', rev = blockOf(edited(), 'DECK');
  const save = () => s.ask('__decklet/file', {method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify({model: rev, log: []})});
  try {
    fs.renameSync(f, away); assert.equal((await s.ask('__decklet')).status, 500); assert.equal((await save()).status, 500); fs.renameSync(away, f);
    assert.equal((await s.ask('__decklet', {headers: {'x-decklet-token': '\u00e9'.repeat(32)}})).status, 403);
    fs.writeFileSync(path.join(path.dirname(f), '.decklet-history'), 'in the way');
    assert.equal((await save()).status, 500); assert.equal(fs.readFileSync(f, 'utf8'), edited());
    assert.equal((await s.ask('__decklet')).status, 200);
  } finally { s.stop(); }
});
