// decklet spell — option C: the build checks every word once, the deck carries the flagged list, the editor underlines
// them on every slide in every browser (CSS Highlight API). The browser's own checker stays on as the second layer: it
// marks the row you type in. Dictionary: nspell + dictionary-en (en-US), OPTIONAL — absent, create writes an empty list
// and says so; nothing ships in the deck but the words and, from 0.10.0, the dictionary's suggestions for them.
import {BUSINESS} from './business-words.mjs';
export const WORD = /\p{L}[\p{L}']*\p{L}|\p{L}/gu; // any script's letters (Systèmes is one word, #158); template.html spellHits uses this exact regex
const strip = h => String(h == null ? '' : h).replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
// a token worth checking: letters only, three or more, no inner capital (LinkedIn, iPhone), not shouting (MCA, PDF)
export const checkable = w => w.length >= 3 && !/^[\p{Lu}']+$/u.test(w) && !/^\p{L}+\p{Lu}/u.test(w.replace(/^./u, c => c.toLowerCase()));
// every text a reader sees: slide rows (text or html), master rows, override rows; icons/svg/lines carry no words
export const textsOf = deck => [...(deck.master || []), ...(deck.slides || []).flatMap(s => s.els || [])].map(r => r && (r.html != null ? strip(r.html) : r.text)).filter(t => typeof t === 'string' && t.trim());
// flags(deck, correct) → sorted unique lowercase words `correct` rejects; a deck may say spell.ignore: ['decklet', …]
const knownWords = deck => new Set([...((deck.spell && deck.spell.ignore) || []), ...(Array.isArray(deck.entities) ? deck.entities : []).flat().flatMap(n => [n, ...String(n).split("'")]).flatMap(n => String(n).match(WORD) || [])].map(w => String(w).toLowerCase()));
export function flags(deck, correct) {
  const known = knownWords(deck);
  const bad = new Set();
  for (const t of textsOf(deck)) for (const w of t.match(WORD) || []) {
    if (!checkable(w) || known.has(w.toLowerCase()) || known.has(w.toLowerCase().replace(/'s$/, ''))) continue;
    if (!correct(w) && !correct(w.toLowerCase())) bad.add(w.toLowerCase());
  }
  return [...bad].sort();
}
// flagMap(deck, correct) → {word: [suggestions]} — what the deck carries from 0.10.0 on. The editor's panel offers these
// without a dictionary and without a right-click; many words return none, which is normal and must read as "no suggestion".
export const SUGGEST_MAX = 5;
export function flagMap(deck, correct) {
  const suggest = typeof correct.suggest === 'function' ? correct.suggest : () => [];
  return Object.fromEntries(flags(deck, correct).map(w => [w, (suggest(w) || []).slice(0, SUGGEST_MAX)]));
}
// the dictionary is optional: null when nspell or dictionary-en is not installed (create says so and writes {})
export async function loadChecker(lang = 'en') {
  if (!/^en(-|$)/i.test(lang)) return null; // one dictionary ships; other langs get the browser's own checker only
  try { const [{default: nspell}, dict] = await Promise.all([import('nspell'), import('dictionary-en')]); const s = nspell(dict.default || dict).personal(BUSINESS.join('\n')); const own = new Set(BUSINESS.map(w => w.split('/')[0])), ok = w => s.correct(w) || own.has(w.toLowerCase().replace(/'s$/, '')); ok.suggest = w => s.suggest(w); return ok; }
  catch { return null; }
}
