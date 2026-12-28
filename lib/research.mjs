import fs from 'node:fs';
import path from 'node:path';
import {FOOT} from './layouts.mjs';
import {expandTemplates, templateVals} from './templates.mjs';

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\b\\.?';
const ALONE = '(?![\\d%]|[.,]\\d|\\s?(?:cm|mm|km|m|kg|g|percent|per cent|thousand|million|billion|trillion)\\b)';
const DAY = `\\d{1,2}(?:st|nd|rd|th)?(?:\\s?[-–]\\s?\\d{1,2}(?:st|nd|rd|th)?)?${ALONE}`;
const YEAR = '(?:,?\\s+(?:19|20)\\d{2}\\b)?';
const NUMBERED = 'pages?|pp?\\.|table|figure|figs?\\.|chart|slide|section|chapter|exhibit|version|top|Fortune|S&P|FTSE|Russell|Nasdaq|ISO(?:/IEC)?|IEC|IEEE|SOC|RFC|NIST';
const NOT_FIGURES = new RegExp([
  'https?://[^\\s|)]+', '(?<![\\w.+-])[\\w.+-]+@[\\w-]+\\.[\\w.]+',
  '(?:\\+\\d{1,3}[\\s.-]?)?\\(\\d{3}\\)\\s?\\d{3}[\\s.-]\\d{4}', '\\b\\d{3}[.-]\\d{3}[.-]\\d{4}\\b', '\\+\\d[\\d\\s.-]{7,}\\d', '\\b0\\d{2,4}\\s\\d{3,4}\\s\\d{3,4}\\b',
  '\\b\\d{4}-\\d{2}(?:-\\d{2})?\\b', `\\b${DAY}\\s+${MONTH}${YEAR}`, `\\b${MONTH}\\s+${DAY}${YEAR}`,
  `\\b(?:[QH][1-4]|FY|CY)\\s?(?:['’]\\d{2}|(?:19|20)\\d{2})(?:\\s?[-–/]\\s?\\d{2,4})?${ALONE}`, `\\b(?:FY|CY)\\s?\\d{2}(?:\\s?[-–/]\\s?\\d{2})?${ALONE}`, `\\b[1-4][QH]\\b(?:\\s?['’]?(?:19|20)?\\d{2}\\b)?${ALONE}`, `['’]\\d{2}\\b${ALONE}`, `\\b(?:19|20)\\d{2}\\s?[-–/]\\s?(?:19|20)?\\d{2}\\b${ALONE}`,
  '(?<![\\d.,])\\d{1,4}[:/]\\d{1,4}(?:[:/]\\d{2,4})?\\b', '\\b\\d{1,2}\\s?[ap]\\.?m\\b',
  `\\b(?:${NUMBERED})\\s?\\d[\\d.,:–-]*${ALONE}`,
].join('|'), 'gi');
const NUMBER = /(?<![\p{L}\d.,#])((?:US)?[$€£¥]\s?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:e[-+]?\d+)?(?!\d|[.,]\d)/giu;
const UNIT = /^(?:\s?(%|×(?!\s?\d))|(\p{L}+)(?![\p{L}\d])|\s(percent|per cent|bps|pp|thousand|million|billion|trillion|[kmbt]|mn|bn|tn)(?!\p{L}))/iu;
const SCALE = {k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12};
const DURATION = /(?<![\p{L}\d.,])(\d{1,3})\s?h(?:ours?|rs?)?\s?(\d{1,2})\s?m(?:in(?:ute)?s?)?(?!\p{L})/giu;
const COUNT = 12;
const CATEGORY = /^(?:sources?\s*[·:.-]?\s*)?(?:(?:company|corporate|public|various|industry|analyst|news|press|online|internal|market)\s+)?(?:announcements?|filings?|reports?|releases?|websites?|sources?|information|estimates?|articles?|research|data|the web|internet)(?:,?\s+(?:19|20)\d{2})?\.?$/i;
const NEEDS_NO_LINK = /(?:^|[|,;:(])\s*(?:brief|derived|name)\s*(?=$|[|,;:.)])/i;

const plain = r => (r.html != null ? String(r.html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&') : String(r.text ?? '')).replace(/\u00a0/g, ' ').replace(/\u2212/g, '-');
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const list = v => Array.isArray(v) ? v : [];

export function figures(text, names = []) {
  let clean = String(text).replace(/\u2212/g, '-');
  for (const n of names) clean = clean.replace(new RegExp(`(?<![\\p{L}\\d])${literal(n)}(?![\\p{L}\\d])`, 'giu'), ' · ');
  const spans = []; clean = clean.replace(DURATION, (raw, h, m) => { const n = 60 * h + +m; spans.push({raw, n, value: n, percent: false, marked: true}); return ' · '; });
  clean = clean.replace(NOT_FIGURES, m => /\d\s+may$/.test(m) ? m : ' · ');
  const out = [];
  for (const m of clean.matchAll(NUMBER)) {
    const [all, money = '', whole, part = ''] = m, end = m.index + all.length, after = clean.slice(end, end + 24), u = UNIT.exec(after), unit = (u?.[1] || u?.[2] || u?.[3] || '').toLowerCase();
    const partOfAName = !u && /^\p{L}/u.test(after) || (/^(?:st|nd|rd|th)$/.test(unit) || unit === 's' && /0$/.test(whole) && !part) || /^[dg]$/.test(unit) && /^\d$/.test(whole + part) || !money && (!unit || unit === 's') && !part && /\p{L}-$/u.test(clean.slice(Math.max(0, m.index - 2), m.index));
    if (!partOfAName) out.push({at: m.index, end: end + (u ? u[0].length : 0), money, unit, whole, part, said: unit && u[0], raw: (all + (unit && u[0])).trim()});
  }
  out.forEach((a, k) => { const b = out[k + 1]; if (b && (/^(?:-|–|\s?to\s?)$/.test(clean.slice(a.end, b.at)) || /^ and $/.test(clean.slice(a.end, b.at)) && /\bbetween $/i.test(clean.slice(0, a.at)))) { if (!a.unit) { a.unit = b.unit; a.raw += b.said; } if (!b.money) { b.money = a.money; b.raw = a.money + b.raw; } } });
  return spans.concat(out.map(({money, unit, whole, part, raw}) => { const n = Number(whole.replace(/,/g, '') + part + (/e[-+]?\d+$/i.exec(raw)?.[0] ?? ''));
    return {raw, n, value: n * (SCALE[unit] || 1), percent: /^(?:%|percent|per cent)$/.test(unit), marked: !!(money || unit || part || whole.includes(','))}; }));
}

const numbersIn = v => typeof v === 'number' ? [Math.abs(v)] : v && typeof v === 'object' ? Object.values(v).flatMap(numbersIn) : [];
const valuesOf = s => (templateVals(s?.template) || []).map(v => s.fill?.[v.key] ?? v.sample);

function slideFigures(rows, values, footTop, names, own) {
  const found = [], sources = [], drawn = values.flatMap(numbersIn);
  const stated = f => f.marked || f.n > COUNT && !(f.n >= 1700 && f.n <= 2100), claim = text => found.push(...figures(text, names).filter(stated));
  const labels = data => { for (const d of list(data)) if (typeof d?.text === 'string') claim(d.text); };
  values.forEach(labels);
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const text = plain(r).trim(), isSource = r.slot === 'source' || /^sources?\s*[:·]/i.test(text) || r.role === 'Caption' && r.y >= footTop;
    if (isSource) sources.push(text);
    else if (r.graphic) found.push(...figures(text, names).filter(f => own.has(text) ? stated(f) : drawn.some(v => near(v, f.n))).map(f => ({...f, bare: true})));
    else claim(text);
    if (r.logo != null) claim(r.name ?? '');
    if (!r.chart) continue;
    labels(r.chart.data);
    for (const d of list(r.chart.data)) if (typeof d?.text !== 'string') for (const v of [d?.value, d?.compare]) if (typeof v === 'number') found.push({raw: String(v), n: Math.abs(v), value: Math.abs(v), bare: true});
    for (const a of list(r.chart.annotations)) claim(a?.text ?? '');
    if (r.chart.source) sources.push(String(r.chart.source));
  }
  return {found: found.filter((f, k) => found.findIndex(g => g.raw === f.raw) === k), sources};
}

const isComplete = line => { const words = line.replace(/https?:\/\/[^\s|)]+/g, ' '); return words !== line && /\b\d{4}-\d{2}-\d{2}\b/.test(words) || NEEDS_NO_LINK.test(line); };

export function researchReport({model, name, text}) {
  const out = {missing: [], unlisted: [], incomplete: [], category: []};
  if (text == null) { out.missing.push(`research ${JSON.stringify(name)} is not a file beside the model: write it there, one row per figure, or drop the research key`); return out; }
  const names = list(model.entities).flat().filter(e => /\d/.test(e)).map(String), listed = text.split('\n').flatMap((line, k) => { const complete = isComplete(line); return figures(line).map(f => ({...f, line: k + 1, complete})); });
  const deck = {w: model.w, h: model.h, slides: structuredClone(list(model.slides))}, values = deck.slides.map(valuesOf), own = deck.slides.map(s => new Set(Object.values(s?.fill || {}).filter(v => typeof v === 'string').map(v => plain({text: v}).trim())));
  expandTemplates(deck);
  for (const [si, s] of deck.slides.entries()) {
    const {found, sources} = slideFigures(list(s?.els), values[si], FOOT.y * (deck.h || 540) / 540 - 0.5, names, own[si]);
    for (const f of found) {
      const rows = listed.filter(r => f.bare ? near(r.n, f.n) || near(r.value, f.value) : r.percent === f.percent && near(r.value, f.value));
      if (!rows.length) out.unlisted.push(`slides[${si}]: ${f.raw} is not in ${name}: add its document, link and date there, or take the number off the slide`);
      else if (!rows.some(r => r.complete)) out.incomplete.push(`slides[${si}]: ${f.raw} has no link and retrieval date in ${name} (line ${rows[0].line}): add them, or put brief (the person gave it) or derived (you worked it out) in a cell of its own`);
    }
    for (const t of sources) if (CATEGORY.test(t.trim())) out.category.push(`slides[${si}]: source "${t.trim()}" names a kind of source: name the document and its date`);
  }
  return out;
}

export function researchOf(modelFile, model) {
  const name = model?.research; if (name == null) return null;
  const file = typeof name === 'string' && name.trim() ? path.resolve(path.dirname(modelFile), name) : null;
  return {name, text: file && fs.statSync(file, {throwIfNoEntry: false})?.isFile() ? fs.readFileSync(file, 'utf8') : null};
}
