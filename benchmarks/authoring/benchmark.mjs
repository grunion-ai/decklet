#!/usr/bin/env node
// decklet authoring benchmark — does an agent following SKILL.md reach FINALIZE PASS on attempt 1, with the deck the prompt asked for?
//   node benchmarks/authoring/benchmark.mjs check [--manifest manifest.json]
//   node benchmarks/authoring/benchmark.mjs score <run-dir> [--out result.json] [--no-webkit] [--no-verify]
// A run dir holds <case>/model.json (and an optional style.json) per case plus run.json {agent, model, cases: {id: {minutes, repairs}}}.
// This script never launches a model: the runner owns models, prompts, timing and transcripts. README.md has the protocol.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {finalize} from '../../bin/finalize.mjs';
import {FORMATS} from '../../bin/validate.mjs';
import {DENSITY} from '../../lib/layouts.mjs';
import {templateVals} from '../../lib/templates.mjs';
import {isMain} from '../../lib/is-main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const COUNTS = ['chart', 'logo', 'donut', 'img'];
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const pattern = p => { try { return new RegExp(p, 'i'); } catch { return null; } };

export function check(manifest, dir = here) {
  const problems = [], ids = new Set();
  if (!Array.isArray(manifest.cases) || !manifest.cases.length) return {problems: ['cases must be a non-empty array']};
  for (const c of manifest.cases) {
    const id = c.id || '?', P = m => problems.push(`${id}: ${m}`);
    if (!/^[a-z0-9-]+$/.test(c.id || '')) P('id must be a slug');
    if (ids.has(c.id)) P('duplicate id'); ids.add(c.id);
    if (!c.prompt || !fs.existsSync(path.join(dir, c.prompt)) || !fs.readFileSync(path.join(dir, c.prompt), 'utf8').trim()) P(`prompt ${c.prompt} not found`);
    if (!FORMATS.includes(c.format)) P(`format "${c.format}" is not one of ${FORMATS.join('|')}`);
    if (!DENSITY[c.density]) P(`density "${c.density}" is not one of ${Object.keys(DENSITY).join('|')}`);
    if (!(Array.isArray(c.slides) && c.slides.length === 2 && c.slides.every(Number.isInteger) && c.slides[0] >= 1 && c.slides[0] <= c.slides[1])) P('slides must be [min, max]');
    if (!Array.isArray(c.entities)) P('entities must be an array');
    if (!c.counts || typeof c.counts !== 'object' || Array.isArray(c.counts)) P('counts must be an object');
    else for (const k of Object.keys(c.counts)) if (!COUNTS.includes(k)) P(`counts.${k} is not one of ${COUNTS.join('|')}`);
    if (!Array.isArray(c.says) || !(c.says.length || c.entities?.length)) P('says must be a list of patterns, with at least one where no company is required');
    else for (const p of c.says) if (!pattern(p)) P(`says "${p}" is not a pattern`);
    if (c.inputs && !fs.existsSync(path.join(dir, c.inputs))) P(`inputs ${c.inputs} not found`);
  }
  return {problems};
}

const nodes = v => v && typeof v === 'object' ? [v, ...Object.values(v).flatMap(nodes)] : [];
const companies = m => new Set((Array.isArray(m.entities) ? m.entities : []).flat().map(e => String(e).toLowerCase()));
const hasGraph = s => nodes(s?.els).some(r => r.chart || r.bar != null || r.donut != null) || (templateVals(s?.template) || []).some(v => s.fill && v.key in s.fill);
const count = (m, kind) => {
  if (kind === 'chart') return m.slides.filter(hasGraph).length;
  const names = companies(m), named = v => kind === 'logo' && v.img && names.has(String(v.alt ?? '').trim().toLowerCase());
  return nodes([m.slides, m.master]).filter(v => v[kind] != null && v[kind] !== '' || named(v)).length;
};
const SEEN = /^(?:text|html|label|name|alt|source|t\d+)$/;
const wordsOf = m => nodes(m.slides).flatMap(v => Object.entries(v).filter(([k, x]) => typeof x === 'string' && (SEEN.test(k) || /^(?:logo|img)$/.test(k) && x[0] === '#') || typeof x === 'number' && (k === 'value' || k === 'compare')).map(([, x]) => String(x).replace(/<[^>]*>/g, ' '))).join('\n');

export function semanticMisses(c, m) {
  const misses = [], n = m.slides.length, fmt = m.format || 'slides', words = wordsOf(m), listed = companies(m);
  if (fmt !== c.format) misses.push(`format ${fmt}, wanted ${c.format}`);
  if (m.density !== c.density) misses.push(`density ${m.density || 'not set'}, wanted ${c.density}`);
  if (n < c.slides[0] || n > c.slides[1]) misses.push(`slides ${n}, wanted ${c.slides[0]}-${c.slides[1]}`);
  for (const e of c.entities) if (!listed.has(e.toLowerCase())) misses.push(`entities missing ${e}`);
  const unseen = c.entities.filter(e => listed.has(e.toLowerCase()) && !words.toLowerCase().includes(e.toLowerCase()));
  if (unseen.length) misses.push(`no slide shows ${unseen.join(', ')}`);
  if (/\bReplace(?: with| ·|$)|\bPLACEHOLDER\b/m.test(words)) misses.push('starter text is still in the deck');
  for (const p of c.says) if (!pattern(p).test(words)) misses.push(`nothing says ${p} from the prompt`);
  for (const [k, want] of Object.entries(c.counts)) { const got = count(m, k); if (got < want) misses.push(`${k} ${got}, wanted at least ${want}`); }
  return misses;
}

const topCodes = receipt => {
  const n = new Map();
  for (const s of receipt.stages) for (const d of s.diagnostics || []) n.set(d.code, (n.get(d.code) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([c]) => c);
};

export async function score(runDir, {manifestPath = path.join(here, 'manifest.json'), verifyFn = null, webkit = 'auto'} = {}) {
  const manifest = read(manifestPath), runFile = path.join(runDir, 'run.json'); if (!fs.existsSync(runFile)) throw new Error(`no run.json in ${runDir}`);
  const run = read(runFile);
  const rows = [];
  for (const c of manifest.cases) {
    const dir = path.join(runDir, c.id), modelFile = path.join(dir, 'model.json'), styleFile = path.join(dir, 'style.json');
    const meta = {repairs: run.cases?.[c.id]?.repairs ?? null, minutes: run.cases?.[c.id]?.minutes ?? null};
    if (!fs.existsSync(modelFile)) { rows.push({case: c.id, status: 'missing', pass: false, finalize: false, misses: ['no model.json'], topCodes: [], ...meta}); continue; }
    try {
      const model = read(modelFile); if (!Array.isArray(model?.slides)) throw new Error('slides is not a list');
      const receipt = await finalize(modelFile, {style: fs.existsSync(styleFile) ? styleFile : null, out: path.join(dir, 'deck.html'), webkit, ...(verifyFn ? {verifyFn} : {}), log: () => {}});
      const misses = semanticMisses(c, model), failed = receipt.stages.find(s => s.status !== 'pass');
      rows.push({case: c.id, status: receipt.ok ? 'finalized' : 'failed', pass: receipt.ok && !misses.length, finalize: receipt.ok, ...(failed ? {failedStage: failed.stage} : {}), misses, topCodes: topCodes(receipt), ...meta});
    } catch (e) { rows.push({case: c.id, status: 'failed', pass: false, finalize: false, failedStage: 'read', misses: [e.message], topCodes: [], ...meta}); }
  }
  return {benchmark: manifest.benchmark, version: manifest.version, agent: run.agent ?? null, model: run.model ?? null, evidence: run.evidence ?? run.agent !== 'reference',
    engine: JSON.parse(fs.readFileSync(path.join(here, '../../package.json'), 'utf8')).version, scoredAt: new Date().toISOString(),
    rows, summary: {passed: rows.filter(r => r.pass).length, total: rows.length}};
}

if (isMain(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2), flag = k => a.includes(k), opt = k => a.includes(k) ? a[a.indexOf(k) + 1] : null;
  if (cmd === 'check') {
    const mp = opt('--manifest') || path.join(here, 'manifest.json'), {problems} = check(read(mp), path.dirname(path.resolve(mp)));
    for (const p of problems) console.error('ERROR   ' + p);
    console.log(problems.length ? `manifest has ${problems.length} problem(s)` : `manifest ok: ${read(mp).cases.length} cases`);
    process.exit(problems.length ? 1 : 0);
  }
  const runDir = a.find(x => !x.startsWith('--') && x !== opt('--out'));
  if (cmd !== 'score' || !runDir) { console.error('usage: node benchmarks/authoring/benchmark.mjs check [--manifest file] | score <run-dir> [--out file] [--no-webkit] [--no-verify]'); process.exit(2); }
  const noVerify = async () => ({ok: true, errors: [], warnings: [], skipped: ['layout parity + AE: --no-verify'], parity: [], diagnostics: []});
  if (!fs.existsSync(path.join(runDir, 'run.json'))) { console.error(`no run.json in ${runDir}: point score at the folder that holds it`); process.exit(2); }
  const r = await score(runDir, {webkit: flag('--no-webkit') ? false : 'auto', ...(flag('--no-verify') ? {verifyFn: noVerify} : {})});
  for (const x of r.rows) console.log(`${x.pass ? 'pass' : 'FAIL'}  ${x.case.padEnd(10)} ${x.status.padEnd(9)} ${x.misses.join('; ') || '-'}  ${x.topCodes.join(', ')}`);
  console.log(`${r.summary.passed}/${r.summary.total} passed${r.evidence ? '' : ' (not evidence: reference candidates)'}`);
  if (opt('--out')) fs.writeFileSync(opt('--out'), JSON.stringify(r, null, 1) + '\n');
}
