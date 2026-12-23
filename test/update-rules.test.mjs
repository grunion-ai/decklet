import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../lib/update/rules.js';

const {NEXT, start, step, view, newer, run} = globalThis.UpdateRules;
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
const MIN = 60e3;

function rig(t, over = {}) {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date'], now: 1e12});
  const calls = [], seen = [];
  const io = {latest: null, edits: 0, down: false, refuse: false, fail: null, can: true, busy: false, note: null, ...over};
  const api = run({
    from: '0.14.0',
    check: async () => { calls.push('check'); if (io.down) throw new TypeError('fetch failed'); return io.latest; },
    pending: () => io.edits,
    save: async () => { calls.push('save'); io.onSave?.(); if (!io.refuse) io.edits = 0; return io.edits; },
    update: async to => { calls.push('update ' + to); if (io.hang) return new Promise(() => {}); await io.gate; if (io.fail) throw io.fail; },
    reload: () => { calls.push('reload'); },
    can: () => io.can,
    held: () => io.busy,
    memory: {get: () => io.note, set: v => { io.note = v; }},
    draw: (v, press) => { io.view = v; io.press = press; seen.push(v ? v.label : null); },
  });
  return {io, api, calls, seen, label: () => io.view?.label ?? null, tick: async ms => { t.mock.timers.tick(ms); await settle(); }};
}

test('update rules: seven states, and only the listed events move between them', () => {
  assert.deepEqual(Object.keys(NEXT), ['current', 'checking', 'available', 'updating', 'done', 'failed', 'offline']);
  const moves = [['current', 'check', 'checking'], ['checking', 'none', 'current'], ['checking', 'newer', 'available'], ['checking', 'lost', 'offline'], ['available', 'press', 'updating'], ['available', 'gone', 'current'], ['available', 'lost', 'offline'], ['updating', 'swapped', 'done'], ['updating', 'stopped', 'failed'], ['updating', 'lost', 'offline'], ['done', 'seen', 'current'], ['failed', 'press', 'updating'], ['failed', 'gone', 'current'], ['offline', 'check', 'checking']];
  for (const [from, event, to] of moves) assert.equal(step(start({state: from}), event).state, to, `${from} ${event}`);
  for (const [from, event] of [['current', 'press'], ['checking', 'press'], ['updating', 'press'], ['done', 'press'], ['offline', 'press'], ['current', 'lost']]) assert.equal(step(start({state: from}), event).state, from, `${from} ignores ${event}`);
});

test('update rules: a version is newer by its numbers, with or without the v', () => {
  assert.deepEqual([newer('0.14.0', '0.15.0'), newer('v0.4.252', 'v0.4.253'), newer('0.9.9', '0.10.0'), newer('0.9.9', '1.0.0')], [true, true, true, true]);
  assert.deepEqual([newer('0.15.0', '0.15.0'), newer('0.15.0', '0.14.9'), newer('0.15.0', 'main'), newer('', '0.15.0'), newer('0.15.0', null)], [false, false, false, false, false]);
});

test('update rules: every state has its words, and only Update and Retry can be pressed', () => {
  const at = (state, over) => view(start({state, from: '0.14.0', to: '0.15.0', ...over}));
  assert.equal(at('current'), null); assert.equal(at('checking'), null); assert.equal(at('offline'), null);
  const words = {available: 'Update', updating: 'Updating', done: 'Updated', failed: 'Retry'};
  for (const [state, label] of Object.entries(words)) assert.equal(at(state).label, label);
  assert.equal(at('current', {asked: true}).label, 'Up to date');
  assert.equal(at('checking', {asked: true}).label, 'Checking');
  assert.equal(at('offline', {waiting: true}).label, 'Offline');
  assert.equal(at('updating', {pending: 2}).label, 'Saving');
  assert.equal(at('updating', {pending: 1}).name, 'Saving 1 change before the update');
  assert.equal(at('available').name, 'Update to 0.15.0');
  assert.equal(at('failed', {reason: 'why'}).note, 'why');
  assert.deepEqual(Object.keys(words).filter(s => at(s).press), ['available', 'failed']);
  assert.deepEqual(Object.keys(words).filter(s => at(s).busy), ['updating']);
});

test('update rules: nothing first appears while someone is busy, and what already shows stays', () => {
  assert.equal(view(start({state: 'available', to: '0.15.0', held: true})), null);
  assert.equal(view(start({state: 'available', to: '0.15.0', held: true, shown: true})).label, 'Update');
});

test('update run: a background check shows nothing until it finds a newer version', async t => {
  const r = rig(t); await settle();
  assert.deepEqual(r.calls, ['check']); assert.deepEqual([...new Set(r.seen)], [null]);
  r.io.latest = '0.15.0'; await r.tick(61 * MIN);
  assert.equal(r.label(), 'Update'); assert.ok(!r.seen.includes('Checking'));
});

test('update run: a check you asked for shows Checking, then Up to date for 3 seconds', async t => {
  const r = rig(t); await settle();
  const p = r.api.ask(); assert.equal(r.label(), 'Checking');
  await p; await settle(); assert.equal(r.label(), 'Up to date');
  await r.tick(3100); assert.equal(r.label(), null);
});

test('update run: the press saves first, then updates once, and a second press does nothing', async t => {
  const r = rig(t, {latest: '0.15.0', edits: 2}); await settle();
  r.seen.length = 0; r.io.press(); assert.equal(r.label(), 'Saving'); r.io.press(); await settle();
  assert.deepEqual(r.calls, ['check', 'save', 'update 0.15.0', 'save', 'reload']);
  assert.equal(r.label(), 'Updating'); assert.deepEqual(r.io.note, {to: '0.15.0'});
});

test('update run: a refused save stops the update and says how many changes wait', async t => {
  const r = rig(t, {latest: '0.15.0', edits: 2, refuse: true}); await settle();
  r.io.press(); await settle();
  assert.deepEqual(r.calls, ['check', 'save']);
  assert.deepEqual([r.label(), r.io.view.note], ['Retry', '2 changes aren’t saved. Nothing was updated.']);
  r.io.refuse = false; r.io.press(); await settle();
  assert.deepEqual(r.calls.slice(2), ['save', 'update 0.15.0', 'save', 'reload']); assert.equal(r.label(), 'Updating');
});

test('update run: a failed update gives its reason, or says which version still runs', async t => {
  const r = rig(t, {latest: '0.15.0', fail: Object.assign(new Error('held'), {reason: 'Claude holds this deck. Nothing was updated.'})}); await settle();
  r.io.press(); await settle(); assert.equal(r.io.view.note, 'Claude holds this deck. Nothing was updated.'); assert.equal(r.io.note, null);
  r.io.fail = new Error('500'); r.io.press(); await settle(); assert.equal(r.io.view.note, 'Didn’t update. Still on 0.14.0.');
});

test('update run: an update with no answer fails after 2 minutes', async t => {
  const r = rig(t, {latest: '0.15.0', hang: true}); await settle();
  r.io.press(); await settle(); assert.equal(r.label(), 'Updating');
  await r.tick(2 * MIN + 100); assert.deepEqual([r.label(), r.io.view.note], ['Retry', 'Didn’t update. Still on 0.14.0.']);
});

test('update run: a lost connection shows Offline only while an update waits, and coming back checks again', async t => {
  const quiet = rig(t); await settle(); quiet.api.lost(); assert.equal(quiet.label(), null); t.mock.timers.reset();
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.api.lost(); assert.equal(r.label(), 'Offline'); assert.ok(!r.io.view.press);
  r.io.down = true; r.api.back(); await settle(); assert.equal(r.label(), 'Offline');
  r.io.down = false; r.api.back(); await settle(); assert.equal(r.label(), 'Update');
  for (const lost of [new TypeError('fetch failed'), Object.assign(new Error('Could not reach the server'), {code: 'offline'})]) {
    r.io.fail = lost; r.io.press(); await settle(); assert.equal(r.label(), 'Offline');
    r.api.back(); await settle(); assert.equal(r.label(), 'Update');
  }
});

test('update run: after the reload it says Updated for 4 seconds, or Retry when the old version came back', async t => {
  const r = rig(t, {note: {to: '0.14.0'}}); await settle();
  assert.equal(r.label(), 'Updated'); assert.equal(r.io.note, null); assert.deepEqual(r.calls, []);
  await r.tick(4100); assert.equal(r.label(), null); t.mock.timers.reset();
  const old = rig(t, {note: {to: '0.15.0'}, latest: '0.15.0'}); await settle();
  assert.deepEqual([old.label(), old.io.view.note], ['Retry', 'Didn’t update. Still on 0.14.0.']);
});

test('update run: it checks again after 15 minutes away and after an hour in view, and not before', async t => {
  const r = rig(t); await settle(); assert.equal(r.calls.length, 1);
  await r.tick(14 * MIN); r.api.seen(); await settle(); assert.equal(r.calls.length, 1);
  await r.tick(2 * MIN); r.api.seen(); await settle(); assert.equal(r.calls.length, 2);
  await r.tick(58 * MIN); assert.equal(r.calls.length, 2);
  await r.tick(3 * MIN); assert.equal(r.calls.length, 3);
});

test('update run: a page that can do nothing with an update never checks', async t => {
  const r = rig(t, {can: false, latest: '0.15.0'}); await settle();
  r.api.ask(); r.api.back(); r.api.seen(); await r.tick(200 * MIN);
  assert.deepEqual(r.calls, []); assert.deepEqual([...new Set(r.seen)], [null]);
});

test('update run: a form or a row being typed in holds the button back until it closes', async t => {
  const r = rig(t, {latest: '0.15.0', busy: true}); await settle();
  assert.equal(r.label(), null); await r.tick(5000); assert.equal(r.label(), null);
  r.io.busy = false; await r.tick(600); assert.equal(r.label(), 'Update');
});

test('update run: only a press updates; time alone never does', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle(); await r.tick(24 * 60 * MIN);
  assert.ok(!r.calls.some(c => c.startsWith('update') || c === 'save')); assert.equal(r.label(), 'Update');
});

test('update run: a later check drops the button when there is nothing left to install', async t => {
  const r = rig(t, {latest: '0.15.0', refuse: true, edits: 1}); await settle();
  r.io.press(); await settle(); assert.equal(r.label(), 'Retry');
  r.io.latest = null; await r.tick(61 * MIN); assert.equal(r.label(), null);
});

test('update run: an agent rewriting the open page reads Updating, then Updated, and a waiting update comes back after it', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.api.rewrite(true, 'the agent wrote a new version'); assert.deepEqual([r.label(), r.io.view.name], ['Updating', 'the agent wrote a new version']);
  r.api.rewrite(false, 'the agent’s version is in'); assert.equal(r.label(), 'Updated');
  await r.tick(4100); assert.equal(r.label(), 'Update');
});

test('update run: a form opened while the update runs is not lost: the reload waits for it, then saves what it left', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.io.press(); r.io.busy = true; await settle();
  assert.deepEqual(r.calls, ['check', 'save', 'update 0.15.0']); await r.tick(30000); assert.ok(!r.calls.includes('reload'));
  assert.equal(r.label(), 'Updating');
  r.io.edits = 1; r.io.busy = false; await r.tick(600);
  assert.deepEqual(r.calls.slice(3), ['save', 'reload']);
});

test('update run: a change that cannot be saved just before the reload stops the reload', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.io.press(); r.io.busy = true; await settle();
  r.io.edits = 1; r.io.refuse = true; r.io.busy = false; await r.tick(600);
  assert.ok(!r.calls.includes('reload')); assert.deepEqual([r.label(), r.io.view.note, r.io.note], ['Retry', '1 change isn’t saved, so this page stays on 0.14.0.', null]);
});

test('update run: asking while a background check is out shows Checking and gets an answer', async t => {
  const r = rig(t); r.api.ask(); assert.equal(r.label(), 'Checking'); await settle();
  assert.equal(r.label(), 'Up to date'); assert.deepEqual(r.calls, ['check']);
  await r.tick(2000); r.api.ask(); await settle(); await r.tick(1500); assert.equal(r.label(), 'Up to date', 'the first answer does not cut the second one short');
});

test('update run: an agent\'s rewrite during a press never says Updated early', async t => {
  const r = rig(t, {latest: '0.15.0', hang: true}); await settle(); r.io.press(); await settle();
  r.api.rewrite(true, 'x'); r.api.rewrite(false, 'x'); assert.equal(r.label(), 'Updating');
});

test('update run: typing that starts during the last save holds the reload too, and what it left is saved', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.io.onSave = () => { if (r.calls.filter(c => c === 'save').length === 2) r.io.busy = true; };
  r.io.press(); await settle(); await r.tick(5000);
  assert.ok(!r.calls.includes('reload'), 'someone is typing');
  r.io.edits = 1; r.io.busy = false; await r.tick(600);
  assert.deepEqual([r.calls, r.io.edits], [['check', 'save', 'update 0.15.0', 'save', 'save', 'reload'], 0]);
});

test('update run: a connection lost during an update ends that press, so nothing reloads until the next one', async t => {
  let open; const r = rig(t, {latest: '0.15.0', gate: new Promise(ok => { open = ok; })}); await settle();
  r.io.press(); await settle(); r.api.lost(); assert.equal(r.label(), 'Offline');
  r.api.back(); await settle(); assert.equal(r.label(), 'Update');
  open(); await settle(); await r.tick(5000);
  assert.deepEqual([r.calls.includes('reload'), r.label(), r.io.note], [false, 'Update', null]);
  r.io.press(); await settle(); assert.equal(r.calls.at(-1), 'reload');
});

test('update run: an update that waits for the connection asks again every minute and reads Offline until it has an answer', async t => {
  const r = rig(t, {latest: '0.15.0'}); await settle();
  r.io.fail = new TypeError('fetch failed'); r.io.press(); await settle(); assert.equal(r.label(), 'Offline');
  r.io.down = true; const from = r.seen.length; await r.tick(MIN);
  assert.deepEqual([r.calls.at(-1), new Set(r.seen.slice(from))], ['check', new Set(['Offline'])], 'it asked, and the button never blinked');
  r.io.down = false; await r.tick(MIN); assert.equal(r.label(), 'Update');
});
