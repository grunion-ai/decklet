import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {create} from '../bin/create.mjs';
import {blockOf} from '../lib/edits.mjs';
import {serve} from '../bin/serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'serve.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'decklet-hosted-'));
const EDIT = 'edit-' + 'e'.repeat(40), VIEW = 'view-' + 'v'.repeat(40);
const model = (one = 'One') => ({w: 960, h: 540, title: 'hosted', slides: [
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: one}]},
  {els: [{x: 60, y: 80, w: 800, role: 'H1', text: 'Two'}]},
]});
let n = 0;
const deckFile = () => { const d = path.join(tmp, 'd' + ++n); fs.mkdirSync(d); const f = path.join(d, 'deck.html'); fs.writeFileSync(f, create(model()).html); return f; };
const host = (file, o = {}) => serve(file, {edit: EDIT, view: VIEW, spell: false, ...o});
const sha = s => '"' + createHash('sha256').update(s).digest('hex') + '"';

function req(s, method, p, {headers = {}, body, host = `127.0.0.1:${s.port}`} = {}) {
  return new Promise((ok, no) => {
    const r = http.request({host: '127.0.0.1', port: s.port, method, path: p, headers: {host, ...headers}}, res => {
      const c = []; res.on('data', x => c.push(x)); res.on('end', () => ok({status: res.statusCode, headers: res.headers, body: Buffer.concat(c).toString()}));
    });
    r.on('error', no); if (body != null) r.write(body); r.end();
  });
}
const get = (s, p, o) => req(s, 'GET', p, o);
const as = (token, extra = {}) => ({'x-decklet-token': token, ...extra});
const putModel = (s, token, rev, body) => req(s, 'PUT', '/__decklet/file', {headers: as(token, {'content-type': 'application/json', 'if-match': rev}), body: JSON.stringify(body)});
const putFile = (s, token, tag, html) => req(s, 'PUT', '/__decklet/file', {headers: as(token, {'content-type': 'text/html', 'if-match': tag}), body: html});
const edited = file => { const html = fs.readFileSync(file, 'utf8'), d = blockOf(html, 'DECK'), log = blockOf(html, 'LOG', []); d.slides[0].els[0].text = 'Uno'; return {rev: d.rev, model: d, log: [...log, {t: '2026-12-22T00:00:00.000Z', s: d.slides[0].id, r: d.slides[0].els[0].id, k: {text: ['One', 'Uno']}, rev: d.rev}]}; };
const rebuilt = (file, text) => create(model(text), {from: file}).html;

function stream(s, token) {
  const events = [];
  const ready = new Promise((ok, no) => {
    const r = http.get({host: '127.0.0.1', port: s.port, path: '/__decklet/events?t=' + token}, res => {
      if (res.statusCode !== 200) return no(new Error('stream ' + res.statusCode));
      let buf = '';
      res.on('data', c => { buf += c; let at; while ((at = buf.indexOf('\n\n')) >= 0) { const m = buf.slice(0, at).match(/^event: (\w+)\ndata: (.*)$/); buf = buf.slice(at + 2); if (m) events.push({ev: m[1], data: JSON.parse(m[2])}); } });
      ok(r);
    });
    r.on('error', no);
  });
  const until = async (pred, ms = 2000) => { const t0 = Date.now(); for (;;) { const hit = events.find(pred); if (hit) return hit; if (Date.now() - t0 > ms) assert.fail('no such event: ' + JSON.stringify(events)); await new Promise(r => setTimeout(r, 20)); } };
  return ready.then(r => ({events, until, close: () => r.destroy()}));
}

test('a hosted deck answers only on its two unlisted links, and the file on disk never carries a token', async () => {
  const f = deckFile(), disk = fs.readFileSync(f, 'utf8'), s = await host(f);
  try {
    assert.equal((await get(s, '/')).status, 404, 'the bare origin lists nothing');
    for (const p of ['/e/nope', '/v/nope', `/e/${VIEW}`, `/v/${EDIT}`]) assert.equal((await get(s, p)).status, 404, p);
    const e = await get(s, `/e/${EDIT}`), v = await get(s, `/v/${VIEW}`);
    assert.equal(e.status, 200); assert.equal(v.status, 200);
    assert.ok(e.body.includes(`<meta name="decklet-host" content="${EDIT}">`)); assert.ok(!e.body.includes('<meta name="decklet-view"')); assert.ok(!e.body.includes(VIEW));
    assert.ok(v.body.includes(`<meta name="decklet-host" content="${VIEW}">`)); assert.ok(v.body.includes('<meta name="decklet-view" content="1">')); assert.ok(!v.body.includes(EDIT));
    for (const r of [e, v]) {
      assert.ok(r.body.includes('<meta name="robots" content="noindex,nofollow">'));
      assert.equal(r.headers['x-robots-tag'], 'noindex, nofollow'); assert.equal(r.headers['referrer-policy'], 'no-referrer');
      assert.equal(r.headers['access-control-allow-origin'], undefined);
    }
    const key = h => h.match(/=\/\*KEY\*\/'([^']+)'\/\*\/KEY\*\//)[1];
    assert.equal(key(e.body), key(disk)); assert.equal(key(v.body), key(disk) + ':view', 'the view page keeps its own browser store');
    assert.deepEqual(blockOf(v.body, 'DECK'), blockOf(disk, 'DECK'));
    const robots = await get(s, '/robots.txt');
    assert.equal(robots.status, 200); assert.equal(robots.body, 'User-agent: *\nDisallow: /\n');
    assert.equal(fs.readFileSync(f, 'utf8'), disk);
  } finally { await s.close(); }
});

test('a write with the edit token saves into the file and keeps the previous file', async () => {
  const f = deckFile(), before = fs.readFileSync(f, 'utf8'), s = await host(f);
  try {
    const e = edited(f), r = await putModel(s, EDIT, e.rev, {model: e.model, log: e.log});
    assert.equal(r.status, 200, r.body);
    const after = fs.readFileSync(f, 'utf8');
    assert.equal(blockOf(after, 'DECK').slides[0].els[0].text, 'Uno'); assert.equal(blockOf(after, 'LOG').length, 1);
    assert.ok(!after.includes(EDIT) && !after.includes(VIEW));
    const hist = fs.readdirSync(path.join(path.dirname(f), '.decklet-history'));
    assert.equal(hist.length, 1); assert.equal(fs.readFileSync(path.join(path.dirname(f), '.decklet-history', hist[0]), 'utf8'), before);
  } finally { await s.close(); }
});

test('every write with the view token is refused and the file is unchanged', async () => {
  const f = deckFile(), disk = fs.readFileSync(f, 'utf8'), s = await host(f);
  try {
    const e = edited(f);
    assert.equal((await putModel(s, VIEW, e.rev, {model: e.model, log: e.log})).status, 403);
    assert.equal((await putFile(s, VIEW, sha(disk), rebuilt(f, 'Agent'))).status, 403);
    for (const [p, body] of [['checkout', {by: 'viewer', ttl: 60}], ['checkin', {}], ['heartbeat', {pending: 1}], ['spell', {words: []}]])
      assert.equal((await req(s, 'POST', '/__decklet/' + p, {headers: as(VIEW, {'content-type': 'application/json'}), body: JSON.stringify(body)})).status, 403, p);
    assert.equal((await req(s, 'DELETE', '/__decklet/file', {headers: as(VIEW)})).status, 403);
    assert.equal(fs.readFileSync(f, 'utf8'), disk);
    assert.ok(!fs.existsSync(path.join(path.dirname(f), '.decklet-history')));
    const probe = await get(s, '/__decklet', {headers: as(VIEW)});
    assert.equal(probe.status, 200, 'the view token still reads');
    const lease = await req(s, 'POST', '/__decklet/checkout', {headers: as(EDIT, {'content-type': 'application/json'}), body: JSON.stringify({by: 'agent', ttl: 60})});
    assert.equal(lease.status, 200, 'the edit token still checks out');
  } finally { await s.close(); }
});

test('a write made on an old version is refused, for a page and for an agent', async () => {
  const f = deckFile(), disk = fs.readFileSync(f, 'utf8'), s = await host(f);
  try {
    const e = edited(f), stale = await putModel(s, EDIT, 'deadbeef00', {model: e.model, log: e.log});
    assert.equal(stale.status, 412); assert.equal(JSON.parse(stale.body).rev, e.rev);
    const next = rebuilt(f, 'Agent'), old = await putFile(s, EDIT, sha('an older file'), next);
    assert.equal(old.status, 412); assert.equal(JSON.parse(old.body).etag, sha(disk));
    assert.equal((await req(s, 'PUT', '/__decklet/file', {headers: as(EDIT, {'content-type': 'text/html'}), body: next})).status, 412, 'no If-Match at all');
    assert.equal(fs.readFileSync(f, 'utf8'), disk);
  } finally { await s.close(); }
});

test('an agent fetches the file, rebuilds it, sends it back on the version it read, and open pages hear about it', async () => {
  const f = deckFile(), s = await host(f);
  try {
    const page = await stream(s, EDIT), viewer = await stream(s, VIEW);
    const got = await get(s, '/__decklet/file', {headers: as(EDIT)}), disk = fs.readFileSync(f, 'utf8');
    assert.equal(got.status, 200); assert.equal(got.body, disk, 'the file exactly as it is on disk'); assert.equal(got.headers.etag, sha(disk));
    assert.equal((await get(s, '/__decklet/file', {headers: as(VIEW)})).body, disk, 'a view token reads it too');
    assert.equal((await get(s, '/__decklet/file')).status, 403);
    const next = rebuilt(f, 'Agent'), rev = blockOf(next, 'DECK').rev;
    assert.notEqual(rev, blockOf(disk, 'DECK').rev, 'a rebuild is a new rev');
    const r = await putFile(s, EDIT, got.headers.etag, next);
    assert.equal(r.status, 200, r.body); assert.deepEqual(JSON.parse(r.body), {ok: true, rev, etag: sha(next)});
    assert.equal(fs.readFileSync(f, 'utf8'), next);
    for (const c of [page, viewer]) assert.deepEqual((await c.until(e => e.ev === 'changed')).data, {rev});
    const hist = fs.readdirSync(path.join(path.dirname(f), '.decklet-history'));
    assert.equal(fs.readFileSync(path.join(path.dirname(f), '.decklet-history', hist[0]), 'utf8'), disk);
    assert.equal((await putFile(s, EDIT, got.headers.etag, rebuilt(f, 'Again'))).status, 412, 'the same version twice is stale the second time');
    page.close(); viewer.close();
  } finally { await s.close(); }
});

test('an agent file with the rev open pages already stand on, or with no deck in it, is refused', async () => {
  const f = deckFile(), disk = fs.readFileSync(f, 'utf8'), s = await host(f);
  try {
    const same = await putFile(s, EDIT, sha(disk), disk.replace('>One<', '>Changed by hand<') + '\n');
    assert.equal(same.status, 422, same.body);
    assert.equal((await putFile(s, EDIT, sha(disk), '<html><body>not a deck</body></html>')).status, 400);
    assert.equal(fs.readFileSync(f, 'utf8'), disk);
  } finally { await s.close(); }
});

test('a page save reaches every open stream, so a view page shows it', async () => {
  const f = deckFile(), s = await host(f);
  try {
    const viewer = await stream(s, VIEW), e = edited(f);
    assert.equal((await putModel(s, EDIT, e.rev, {model: e.model, log: e.log})).status, 200);
    assert.deepEqual((await viewer.until(x => x.ev === 'changed')).data, {rev: e.rev});
    viewer.close();
  } finally { await s.close(); }
});

test('the public host name is accepted, any other Host is refused, and the health route answers every Host', async () => {
  const f = deckFile(), s = await host(f, {hosts: ['decks.example']});
  try {
    assert.equal((await get(s, `/v/${VIEW}`, {host: 'decks.example'})).status, 200);
    assert.equal((await get(s, `/v/${VIEW}`, {host: 'evil.example'})).status, 421);
    assert.equal((await get(s, `/v/${VIEW}`, {host: 'decks.example.evil.example'})).status, 421);
    const h = await get(s, '/healthz', {host: 'healthcheck.railway.app'});
    assert.equal(h.status, 200); assert.deepEqual(JSON.parse(h.body), {ok: true});
    assert.ok(!h.body.includes(EDIT) && !h.body.includes(VIEW));
  } finally { await s.close(); }
});

test('history keeps the newest files up to the cap', async () => {
  const f = deckFile(), s = await host(f, {keep: 2});
  try {
    for (const word of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
      const html = fs.readFileSync(f, 'utf8'), d = blockOf(html, 'DECK'), was = d.slides[0].els[0].text; d.slides[0].els[0].text = word;
      const log = [...blockOf(html, 'LOG', []), {t: new Date().toISOString(), s: d.slides[0].id, r: d.slides[0].els[0].id, k: {text: [was, word]}, rev: d.rev}];
      assert.equal((await putModel(s, EDIT, d.rev, {model: d, log})).status, 200);
      await new Promise(r => setTimeout(r, 5));
    }
    const hist = fs.readdirSync(path.join(path.dirname(f), '.decklet-history')).sort((a, b) => a.split('-').pop().localeCompare(b.split('-').pop()));
    assert.equal(hist.length, 2);
    assert.equal(blockOf(fs.readFileSync(path.join(path.dirname(f), '.decklet-history', hist[1]), 'utf8'), 'DECK').slides[0].els[0].text, 'Tres');
  } finally { await s.close(); }
});

const run = (args, env) => { const child = spawn(process.execPath, [bin, ...args], {stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, ...env}}); let out = '', err = '';
  child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { err += c; });
  return {child, line: new Promise((ok, no) => { child.stdout.on('data', () => { if (out.includes('\n')) ok(out); }); child.on('exit', code => no(Object.assign(new Error('exited ' + code), {code, err}))); }), text: () => out + err}; };
const stop = child => new Promise(r => { if (child.exitCode != null) return r(); child.on('exit', r); child.kill('SIGTERM'); });

test('the command reads its tokens, port, bind address, host names and data directory from the environment and prints no token', async () => {
  const seed = deckFile(), data = path.join(path.dirname(seed), 'volume', 'decks');
  const p = run([seed, '--host', '0.0.0.0'], {DECKLET_EDIT_TOKEN: EDIT, DECKLET_VIEW_TOKEN: VIEW, DECKLET_DATA: data, DECKLET_HOSTS: 'decks.example', PORT: '0'});
  try {
    const line = await p.line, port = +new URL(line.trim()).port, s = {port};
    assert.match(line, /^http:\/\/0\.0\.0\.0:\d+\/\n$/);
    assert.ok(!p.text().includes(EDIT) && !p.text().includes(VIEW));
    const served = path.join(data, 'deck.html');
    assert.equal(fs.readFileSync(served, 'utf8'), fs.readFileSync(seed, 'utf8'), 'the first start copies the deck into the data directory');
    assert.equal((await get(s, `/e/${EDIT}`, {host: 'decks.example'})).status, 200);
    const e = edited(served);
    assert.equal((await putModel(s, EDIT, e.rev, {model: e.model, log: e.log})).status, 200);
    assert.equal(blockOf(fs.readFileSync(served, 'utf8'), 'DECK').slides[0].els[0].text, 'Uno');
    assert.equal(blockOf(fs.readFileSync(seed, 'utf8'), 'DECK').slides[0].els[0].text, 'One', 'the seed is left alone');
    await stop(p.child);
    const again = run([seed, '--host', '0.0.0.0'], {DECKLET_EDIT_TOKEN: EDIT, DECKLET_VIEW_TOKEN: VIEW, DECKLET_DATA: data, PORT: '0'});
    try { await again.line; assert.equal(blockOf(fs.readFileSync(served, 'utf8'), 'DECK').slides[0].els[0].text, 'Uno', 'a restart keeps the saved deck'); } finally { await stop(again.child); }
  } finally { await stop(p.child); }
});

test('the command refuses a missing, short or shared token', async () => {
  const f = deckFile();
  for (const env of [{DECKLET_EDIT_TOKEN: EDIT, DECKLET_VIEW_TOKEN: ''}, {DECKLET_EDIT_TOKEN: 'short', DECKLET_VIEW_TOKEN: VIEW}, {DECKLET_EDIT_TOKEN: EDIT, DECKLET_VIEW_TOKEN: EDIT}]) {
    const p = run([f], env);
    const e = await p.line.then(() => null, x => x);
    assert.equal(e && e.code, 2, JSON.stringify(Object.keys(env)));
    assert.ok(!p.text().includes(EDIT), 'the refusal does not print a token');
    await stop(p.child);
  }
});
