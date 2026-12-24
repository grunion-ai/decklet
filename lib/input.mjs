import fs from 'node:fs';

export class InputError extends Error {}
const NO_STYLE = 'Leave --style out for the built-in look, or copy a kit from examples/styles/';
const WHY = {ENOENT: 'no such file', ENOTDIR: 'no such file', EISDIR: 'a folder, not a file'};

export function readText(file, hint) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (e) { throw WHY[e.code] ? new InputError(`${file}: ${WHY[e.code]}${hint ? '. ' + hint : ''}`) : e; }
}
export function readJson(file, hint) {
  const text = readText(file, hint);
  try { return JSON.parse(text); } catch (e) { throw new InputError(`${file}: not valid JSON. ${e.message.replace(/\s+/g, ' ')}`); }
}
export function readStyle(file) {
  if (typeof file !== 'string') throw new InputError(`--style names no file. ${NO_STYLE}`);
  return readJson(file, NO_STYLE);
}
export function readDeck(file) {
  const html = readText(file);
  if (!/\/\*DECK\*\//.test(html)) throw new InputError(`${file}: not a decklet file`);
  return html;
}
export function exitOnInput(e) {
  if (!(e instanceof InputError)) throw e;
  console.error(e.message); process.exit(2);
}
export const orExit = read => { try { return read(); } catch (e) { return exitOnInput(e); } };
