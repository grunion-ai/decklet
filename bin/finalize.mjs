#!/usr/bin/env node
// decklet finalize — model.json (+ style.json) → a verified deck.html and one receipt, in one command.
//   node bin/finalize.mjs model.json [--style style.json] --out deck.html [--format …] [--space WxH] [--title …] [--from prev.html]
//                         [--verify-out dir] [--webkit | --no-webkit]
//   node bin/finalize.mjs --check deck.html   exit 0 only when the deck's receipt passed and still matches the file's bytes
// Stages, stopping at the first that does not pass: validate --strict (with the style) → create (with the same style) → verify --strict.
// Writes <deck stem>.finalize.json whatever happened. Exit 0 only when every stage passed; a verify that could not render is skipped, not passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {validateModel, validate} from './validate.mjs';
import {create, writeDeck} from './create.mjs';
import {modelOf, verify} from './verify.mjs';
import {loadChecker} from '../lib/spell.mjs';
import {createCheck} from '../lib/update/check.mjs';
import {engineVersion} from '../lib/update/engine.mjs';
import {isMain} from '../lib/is-main.mjs';
import {exitOnInput, readDeck, readJson, readStyle} from '../lib/input.mjs';
import {changedLines, lookLines} from '../lib/look.mjs';
import {researchOf} from '../lib/research.mjs';

const sha = buf => createHash('sha256').update(buf).digest('hex');
const ident = file => ({path: path.resolve(file), sha256: sha(fs.readFileSync(file))});
export const PACKAGE_URL = 'https://raw.githubusercontent.com/grunion-ai/decklet/main/package.json';
const curl = async url => (await promisify(execFile)('curl', ['-fsSL', '--max-time', '4', url], {timeout: 5000})).stdout;
const defaultCache = () => path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'decklet', 'update.json');

export async function updateCheck({installed, fetchText = curl, cacheFile = defaultCache(), env = process.env, now = Date.now()} = {}) {
  if (env.DECKLET_NO_UPDATE_CHECK === '1') return null;
  let source = 'cache';
  const check = createCheck({version: installed, cacheFile, now: () => now, read: async () => {
    source = 'unavailable';
    const {version} = JSON.parse(await fetchText(PACKAGE_URL));
    source = 'network';
    return version;
  }});
  await check.refresh();
  if (source === 'cache' && !(now - (check.status()?.checkedAt ?? 0) < 864e5)) await check.refresh(true);
  const s = source === 'unavailable' ? null : check.status();
  return {installed, available: s?.latest ?? null, noticeRequired: !!s?.behind, source: s ? source : 'unavailable', checkedAt: new Date(s?.checkedAt ?? now).toISOString()};
}

export const receiptPath = out => out.replace(/\.html?$/i, '') + '.finalize.json';

export function checkReceipt(deckFile) {
  const rp = receiptPath(deckFile);
  if (!fs.existsSync(rp)) return {ok: false, message: `no receipt at ${rp}: run finalize`};
  const receipt = JSON.parse(fs.readFileSync(rp, 'utf8'));
  if (!receipt.ok || !receipt.deck) return {ok: false, receipt, message: `the run in ${rp} did not pass: rerun finalize`};
  const actual = fs.existsSync(deckFile) ? sha(fs.readFileSync(deckFile)) : null;
  if (actual !== receipt.deck.sha256) return {ok: false, receipt, actual, message: `receipt is for ${receipt.deck.sha256.slice(0, 12)}…, file is ${actual ? actual.slice(0, 12) + '…' : 'missing'}: rerun finalize`};
  return {ok: true, receipt, actual, message: `receipt matches ${actual.slice(0, 12)}…`};
}

export async function finalize(modelFile, {style = null, out, format, space, title, from = null, verifyOut = null, webkit = 'auto', verifyFn = verify, update = null, log = console.log} = {}) {
  const model = readJson(modelFile), styleObj = style ? readStyle(style) : null, before = from ? modelOf(readDeck(from)) : null;
  const checking = update ? updateCheck({installed: engineVersion(), ...update}) : null;
  const receipt = {engine: engineVersion(), model: ident(modelFile), style: style ? ident(style) : null, deck: null, stages: [], ok: false};
  const stage = (name, run) => async () => {
    const t = Date.now(), r = await run();
    receipt.stages.push({stage: name, status: r.status, errors: r.errors || [], warnings: r.warnings || [], ...(r.diagnostics ? {diagnostics: r.diagnostics} : {}), ...(r.skipped?.length ? {skipped: r.skipped} : {}), ...(r.look ? {look: r.look} : {}), ...(r.moved ? {moved: r.moved} : {}), ms: Date.now() - t});
    return r.status === 'pass';
  };
  const stages = [
    stage('validate', () => {
      const v = validateModel(model, styleObj, researchOf(modelFile, model));
      return {status: v.ok && !v.warnings.length ? 'pass' : 'fail', errors: v.errors, warnings: v.warnings, diagnostics: v.diagnostics};
    }),
    stage('create', async () => {
      const spell = await loadChecker(model.lang || 'en');
      const {html, deck} = create(model, {style: styleObj, format, space, title, from, spell});
      const v = validate(deck);
      if (!v.ok) return {status: 'fail', errors: v.errors, warnings: v.warnings, diagnostics: v.diagnostics};
      writeDeck(out, html);
      receipt.deck = ident(out);
      return {status: 'pass', warnings: v.warnings, diagnostics: v.diagnostics};
    }),
    stage('verify', async () => {
      const r = await verifyFn(out, {out: verifyOut, strict: true, webkit, before, log: () => {}});
      const noRender = (r.skipped || []).some(s => s.startsWith('layout parity'));
      return {status: !r.ok ? 'fail' : noRender ? 'skipped' : 'pass', errors: r.errors, warnings: r.warnings, diagnostics: r.diagnostics, skipped: r.skipped, look: r.look, moved: r.moved};
    }),
  ];
  for (const run of stages) if (!await run()) break;
  for (const name of ['validate', 'create', 'verify'].slice(receipt.stages.length)) receipt.stages.push({stage: name, status: 'not-run', errors: [], warnings: [], ms: 0});
  receipt.ok = receipt.stages.every(s => s.status === 'pass');
  if (checking) { const u = await checking; if (u) receipt.update = u; }
  fs.mkdirSync(path.dirname(path.resolve(out)), {recursive: true}); fs.writeFileSync(receiptPath(out), JSON.stringify(receipt, null, 1));
  return receipt;
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), o = {}; let file = null;
  if (a[0] === '--check') {
    if (!a[1]) { console.error('usage: node bin/finalize.mjs --check deck.html'); process.exit(2); }
    const c = checkReceipt(a[1]);
    (c.ok ? console.log : console.error)(c.message);
    process.exit(c.ok ? 0 : 1);
  }
  for (let k = 0; k < a.length; k++) if (a[k].startsWith('--')) o[a[k].slice(2)] = a[k + 1] && !a[k + 1].startsWith('--') ? a[++k] : true; else file = a[k];
  if (!file || !o.out) { console.error('usage: node bin/finalize.mjs model.json [--style style.json] --out deck.html [--format …] [--space WxH] [--title …] [--from prev.html] [--verify-out dir] [--webkit | --no-webkit]'); process.exit(2); }
  const r = await finalize(file, {style: o.style || null, out: o.out, format: o.format, space: o.space, title: o.title, from: o.from || null, verifyOut: o['verify-out'] || null, webkit: o['no-webkit'] ? false : o.webkit ? true : 'auto', update: {}}).catch(exitOnInput);
  const mark = {pass: '✓', fail: '✗', skipped: '–', 'not-run': ' '};
  for (const s of r.stages) {
    console.log(`${mark[s.status]} ${s.stage.padEnd(9)} ${s.status}${s.status === 'not-run' ? '' : ` · ${s.errors.length} errors · ${s.warnings.length} warnings · ${s.ms} ms`}`);
    for (const m of s.errors) console.log('  ERROR   ' + m);
    for (const m of s.warnings) console.log('  warning ' + m);
    for (const m of s.skipped || []) console.log('  skipped ' + m);
    for (const l of s.look ? lookLines(s.look.slides, s.look.small) : []) console.log('  look    ' + l);
    for (const l of s.moved ? changedLines(s.moved) : []) console.log('  since   ' + l);
  }
  if (r.update?.noticeRequired) console.log(`update  decklet ${r.update.available} is out (installed ${r.update.installed}): mention it once, never install`);
  console.log(`receipt ${receiptPath(o.out)}`);
  console.log(r.ok ? 'FINALIZE PASS' : 'FINALIZE FAIL');
  process.exit(r.ok ? 0 : 1);
}
