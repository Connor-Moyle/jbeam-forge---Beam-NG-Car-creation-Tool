import type { CarFile } from '../project/schema';

type Out = { path: string; text?: string; base64?: string };

const objectIn = (text: string | undefined): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(text ?? '');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * The car's own Lua, input actions and key maps, with the mod's files. Scripts write their actions
 * and keys to files of the same names: both go in, the scripts' first where they say the same thing.
 */
export function withCarFiles(files: readonly Out[], own: readonly CarFile[] | undefined, root: string): Out[] {
  const out = [...files];
  for (const f of own ?? []) {
    const path = `${root}/${f.path}`;
    const i = out.findIndex((x) => x.path.toLowerCase() === path.toLowerCase());
    if (i < 0) {
      out.push({ path, text: f.text });
      continue;
    }
    const [mine, theirs] = [objectIn(out[i]!.text), objectIn(f.text)];
    if (!mine || !theirs) continue;
    const bindings = [mine.bindings, theirs.bindings].flatMap((b) => (Array.isArray(b) ? (b as unknown[]) : []));
    out[i] = { path: out[i]!.path, text: `${JSON.stringify({ ...theirs, ...mine, ...(bindings.length ? { bindings } : {}) }, null, 2)}\n` };
  }
  return out;
}

/** What's wrong with a file's text, or null: JSON has to be an object (the game takes comments and loose commas, so only plain breaks count). */
export function looseJsonProblem(text: string): string | null {
  return text.trim().startsWith('{') && text.trim().endsWith('}') ? null : 'It has to be one object: { … }.';
}
