import { parseJbeam, type JbeamValue } from '../jbeam/parse';
import type { Setting } from './catalogue';

/** What was typed, as jbeam: a number, true/false, a list or object, else the text itself. Undefined when it can't be read. */
export function readValue(raw: string, was: JbeamValue | undefined, known?: Setting): JbeamValue | undefined {
  const t = raw.trim();
  if (/^[[{]/.test(t)) {
    try {
      return parseJbeam(t).value;
    } catch {
      return undefined;
    }
  }
  if (t === 'true' || t === 'false') return t === 'true';
  // A part or node may be called "12": what was words stays words.
  if (known?.type === 'text' || (typeof was === 'string' && was !== '' && !was.startsWith('$') && known?.type !== 'number')) return t;
  const n = Number(t.replace(/[, _](?=\d)/g, ''));
  return t !== '' && Number.isFinite(n) ? n : t;
}

/** A list of rows of the same length (a torque curve: rpm, Nm), with a heading row or none. */
export const isGrid = (v: JbeamValue | undefined): v is JbeamValue[][] =>
  Array.isArray(v) && v.length > 1 && v.length <= 200 && v.every((r) => Array.isArray(r) && r.length > 0 && r.length <= 8 && r.length === (v[0] as JbeamValue[]).length && r.every((c) => typeof c === 'number' || typeof c === 'string'));
