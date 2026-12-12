import type { SuspensionSet } from '../ipc-contract';
import { GAME_LIBRARY } from './library';

/**
 * Complete suspensions, engines, gearboxes and panels cut from the game's cars, a folder each:
 * set.json, jbeam.json, the model, and what it bolts to. The desktop app cuts them all (gigabytes);
 * the in-game version has the ones sent to it.
 */
export const GAME_SETS = `${GAME_LIBRARY}/sets`;

/** The folder a set is kept in, from its id ("etk800/etk800_suspension_F", "import:ab12/car/engine"). */
export function setFolder(id: string): string {
  return id
    .split('/')
    .map((p) => p.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '_'))
    .filter(Boolean)
    .join('/');
}

type SetFile = Omit<SuspensionSet, 'id' | 'mesh' | 'jbeam' | 'logo'> & { mesh: string; logo: string | null };

/** A set.json, with its files where they are. */
export function setFromFile(text: string, id: string, at: (file: string) => string): SuspensionSet {
  const s = JSON.parse(text) as SetFile;
  return { ...s, kind: s.kind ?? 'suspension', slotType: s.slotType ?? '', id, mesh: at(s.mesh), jbeam: at('jbeam.json'), logo: s.logo ? at(s.logo) : null };
}
