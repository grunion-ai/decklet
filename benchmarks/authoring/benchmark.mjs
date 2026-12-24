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
import {expandTemplates} from '../../lib/templates.mjs';
import {isMain} from '../../lib/is-main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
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
    if (!Array.isArray(c.says) || !(c.says.length || c.entities?.length)) P('says must be a list of [what, pattern…], with at least one where no company is required');
    else for (const say of c.says) if (!Array.isArray(say) || say.length < 2) P(`says ${JSON.stringify(say)} must be [what, pattern…]`); else for (const p of say.slice(1)) if (!pattern(p)) P(`says "${p}" is not a pattern`);
    if (c.draws && !(Array.isArray(c.draws) && c.draws.every(d => Array.isArray(d) && d.length === 2 && d.every(Number.isFinite)))) P('draws must be a list of [from, to] numbers');
    if (c.logos && !Number.isInteger(c.logos)) P('logos must be a whole number');
    if (c.inputs && !fs.existsSync(path.join(dir, c.inputs))) P(`inputs ${c.inputs} not found`);
  }
  return {problems};
}

const nodes = v => v && typeof v === 'object' ? [v, ...Object.values(v).flatMap(nodes)] : [];
const numbers = v => typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : [];
const rowsOf = s => Array.isArray(s?.els) ? s.els.filter(r => r && typeof r === 'object') : [];
const asPrinted = m => { const deck = {w: m.w, h: m.h, slides: structuredClone(m.slides)}; expandTemplates(deck); return deck.slides; };
const wordsOn = s => rowsOf(s).flatMap(r => [r.text, r.html, r.name, ...(r.chart?.data || []).flatMap(d => [d.label, d.text, d.value, d.compare]), ...(r.chart?.annotations || []).map(a => a.text)]).filter(x => x != null).map(x => String(x).replace(/<[^>]*>/g, '')).join(' ').replace(/\s+/g, ' ');
const isGraphic = r => !!(r.chart || r.bar != null || r.donut != null || r.img || r.logo || r.svg || r.icon == null && r.h != null && r.bg && r.text == null);
const UNITS = [1, 1000, 1 / 1000, 60, 1 / 60];
const drawsPair = (raw, printed, [from, to]) => {
  const at = (list, n) => list.findIndex(x => Math.abs(x - n) <= 0.01 * n), series = [...rowsOf(raw).filter(r => r.chart).map(r => numbers(r.chart.data)), numbers(raw?.fill)];
  if (series.some(list => UNITS.some(u => { const a = at(list, from * u); return a >= 0 && at(list.slice(a + 1), to * u) >= 0; }))) return true;
  const words = wordsOn(printed), says = n => new RegExp(`(?<![\\d.,])${n.toLocaleString('en-US').replace(',', ',?')}(?![\\d]|[.,]\\d)`).test(words);
  return rowsOf(raw).filter(r => r.bar != null || r.donut != null).length >= 2 && says(from) && says(to);
};

export function semanticMisses(c, m) {
  const misses = [], n = m.slides.length, fmt = m.format || 'slides', printed = asPrinted(m), words = printed.map(wordsOn).join('\n'), seen = JSON.stringify(m.slides).toLowerCase();
  const listed = new Set((Array.isArray(m.entities) ? m.entities : []).flat().map(e => String(e).toLowerCase()));
  if (fmt !== c.format) misses.push(`format ${fmt}, wanted ${c.format}`);
  if (m.density !== c.density) misses.push(`density ${m.density || 'not set'}, wanted ${c.density}`);
  if (n < c.slides[0] || n > c.slides[1]) misses.push(`slides ${n}, wanted ${c.slides[0]}-${c.slides[1]}`);
  for (const e of c.entities) if (!listed.has(e.toLowerCase())) misses.push(`entities missing ${e}`);
  const unseen = c.entities.filter(e => listed.has(e.toLowerCase()) && !seen.includes(e.toLowerCase()));
  if (unseen.length) misses.push(`no slide shows ${unseen.join(', ')}`);
  if (/\bReplace(?: with| ·|$)|\bPLACEHOLDER\b/m.test(words)) misses.push('starter text is still in the deck');
  for (const [what, ...ways] of c.says) if (!ways.some(p => pattern(p).test(words))) misses.push(`no slide says ${what}`);
  if (c.draws && !c.draws.some(pair => m.slides.some((s, k) => drawsPair(s, printed[k], pair)))) misses.push(`no slide draws ${c.draws.map(p => p.join(' to ')).join(' or ')}`);
  if (c.graphicOnEverySlide) { const bare = printed.flatMap((s, k) => rowsOf(s).some(isGraphic) ? [] : [k + 1]); if (bare.length) misses.push(`no graphic on slide ${bare.join(', ')}`); }
  if (c.logos) {
    const files = new Set(nodes([m.slides, m.master]).flatMap(v => v.logo ? [v.logo] : v.img && c.entities.some(e => String(v.alt ?? '').toLowerCase().includes(e.toLowerCase())) ? [v.img] : []));
    if (files.size < c.logos) misses.push(`${files.size} different logos, wanted ${c.logos}`);
  }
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
