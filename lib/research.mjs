import fs from 'node:fs';
import path from 'node:path';

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*';
const DAY = '\\d{1,2}(?:st|nd|rd|th)?';
const NOT_FIGURES = new RegExp(`https?://\\S+|\\b\\d{4}-\\d{2}(?:-\\d{2})?\\b|\\b${DAY}\\s+${MONTH}\\b(?:,?\\s+\\d{4})?|\\b${MONTH}\\.?\\s+${DAY}\\b(?:,?\\s+\\d{4})?|\\b\\d{1,4}[:/]\\d{1,4}(?:[:/]\\d{2,4})?\\b|\\bpages?\\s+\\d+|\\bp\\.\\s?\\d+`, 'gi');
const FIGURE = /(?<![\p{L}\d.,#])([$€£¥])?\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:\s?(%|percent|bps|thousand|million|billion|trillion|[x×](?!\p{L})|(?:[kmbt]|mn|bn|tn)(?!\p{L})))?(?![\p{L}\d])/giu;
const SCALE = {k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12};
const COUNT = 12;
const CATEGORY = /^(?:sources?\s*[·:.-]?\s*)?(?:(?:company|corporate|public|various|industry|analyst|news|press|online|internal|market)\s+)?(?:announcements?|filings?|reports?|releases?|websites?|sources?|information|estimates?|articles?|research|data|the web|internet)\.?$/i;

const plain = r => String(r.text ?? r.html ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&');
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

export function figures(text) {
  return [...String(text).replace(NOT_FIGURES, ' ').matchAll(FIGURE)].map(([raw, money, whole, part = '', unit = '']) => {
    const n = Number(whole.replace(/,/g, '') + part), u = unit.toLowerCase();
    return {raw: raw.trim(), n, value: n * (SCALE[u] || 1), percent: u === '%' || u === 'percent', marked: !!(money || unit || part || whole.includes(','))};
  });
}
const claims = text => figures(text).filter(f => f.marked || f.n > COUNT && !(f.n >= 1900 && f.n <= 2100));

const sourceRow = r => r.slot === 'source' || /^\s*sources?\b/i.test(plain(r));
function slideFigures(s) {
  const found = [], sources = [], say = (t, slot) => { const r = {text: t, slot}; if (sourceRow(r)) sources.push(plain(r).trim()); else found.push(...claims(plain(r))); };
  const data = list => { for (const d of Array.isArray(list) ? list : []) { if (!d) continue; if (typeof d.text === 'string') found.push(...claims(d.text)); else for (const v of [d.value, d.compare]) if (typeof v === 'number') found.push({raw: String(v), n: v, value: v, percent: false, bare: true}); } };
  for (const r of s.els || []) { if (!r) continue; if (r.text != null || r.html != null) say(plain(r), r.slot); if (r.chart) { data(r.chart.data); if (r.chart.source) sources.push(r.chart.source); } }
  for (const [k, v] of Object.entries(s.fill || {})) if (typeof v === 'string') say(v, k); else if (k === 'data') data(v);
  return {found: found.filter((f, k) => found.findIndex(g => g.raw === f.raw) === k), sources};
}

export function researchReport({model, name, text}) {
  const out = {missing: [], unlisted: [], incomplete: [], category: []};
  if (text == null) { out.missing.push(`research "${name}" is not beside the model: write it there, one row per figure, or drop the research key`); return out; }
  const listed = text.split('\n').flatMap((line, k) => { const complete = /https?:\/\/\S/.test(line) && /\b\d{4}-\d{2}-\d{2}\b/.test(line) || /\b(?:brief|derived)\b/i.test(line); return figures(line).map(f => ({...f, line: k + 1, complete})); });
  for (const [si, s] of (Array.isArray(model.slides) ? model.slides : []).entries()) {
    const {found, sources} = slideFigures(s || {});
    for (const f of found) {
      const rows = listed.filter(r => f.bare ? near(r.n, f.n) || near(r.value, f.value) : r.percent === f.percent && near(r.value, f.value));
      if (!rows.length) out.unlisted.push(`slides[${si}]: ${f.raw} is not in ${name}: add its document, link and date there, or take the number off the slide`);
      else if (!rows.some(r => r.complete)) out.incomplete.push(`slides[${si}]: ${f.raw} has no link and retrieval date in ${name} (line ${rows[0].line})`);
    }
    for (const t of sources) if (CATEGORY.test(t.trim())) out.category.push(`slides[${si}]: source "${t.trim()}" names a kind of source: name the document and its date`);
  }
  return out;
}

export function researchOf(modelFile, model) {
  if (!model || typeof model.research !== 'string') return null;
  const file = path.resolve(path.dirname(modelFile), model.research);
  return {name: model.research, text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null};
}
