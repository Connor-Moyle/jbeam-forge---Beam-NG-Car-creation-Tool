import { flexMeshes, propMeshes } from '../beamng/cutSets';
import { isJbeamObject, parseJbeam, type JbeamObject } from '../jbeam/parse';
import type { ReferenceCar } from '../project/schema';
import { mainPart, partsOfConfig, readPc, type CarConfig } from './configs';

/** A car brought over from BeamNG keeps its jbeam and .pc files with the project: its configurations are told from those. */
export interface ReferenceConfigs {
  own: Map<string, JbeamObject>;
  main: string | null;
  /** `file`: the .pc's name without its ending. */
  configs: { file: string; name: string }[];
  /** The one the game spawns. */
  standard: string | null;
  known: string[];
}

const objectOf = (text: string | undefined): JbeamObject | null => {
  try {
    const v = text === undefined ? null : parseJbeam(text).value;
    return isJbeamObject(v) ? v : null;
  } catch {
    return null;
  }
};

/** "200bx_type_ls_A" for people. The game's own names are translation keys its files don't hold. */
const readable = (file: string) => file.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());

const done = new WeakMap<object, ReferenceConfigs>();

export function referenceConfigs(reference: ReferenceCar | null | undefined): ReferenceConfigs | null {
  if (!reference || reference.kind !== 'game' || !/^beamng/i.test(reference.game ?? '')) return null;
  const { files } = reference;
  const had = done.get(files);
  if (had) return had;
  const own = new Map<string, JbeamObject>();
  for (const [path, text] of Object.entries(files)) {
    if (!/\.jbeam$/i.test(path)) continue;
    for (const [name, body] of Object.entries(objectOf(text) ?? {})) if (isJbeamObject(body) && !own.has(name)) own.set(name, body);
  }
  const configs = Object.keys(files)
    .flatMap((path) => /^([^/]+)\.pc$/i.exec(path)?.[1] ?? [])
    .sort((a, b) => a.localeCompare(b))
    .map((file) => {
      const said = objectOf(files[`info_${file}.json`])?.Configuration;
      return { file, name: typeof said === 'string' && said && !/^vehiclesData\./.test(said) ? said : readable(file) };
    });
  const standard = objectOf(files['info.json'])?.default_pc;
  const out: ReferenceConfigs = {
    own,
    main: mainPart(own, null),
    configs,
    standard: typeof standard === 'string' && configs.some((c) => c.file === standard) ? standard : (configs[0]?.file ?? null),
    known: [...new Set([...own.values()].flatMap((b) => [...flexMeshes(b), ...propMeshes(b)]))],
  };
  done.set(files, out);
  return out;
}

/** What one of them puts on the car. Null when it isn't there or can't be read. */
export function referenceConfig(reference: ReferenceCar | null | undefined, file: string | null | undefined): CarConfig | null {
  const car = referenceConfigs(reference);
  const text = file && reference?.files[`${file}.pc`];
  if (!car || !text) return null;
  try {
    const { main, picks } = readPc(text);
    const root = mainPart(car.own, main);
    return root ? { model: reference.carId, file, name: car.configs.find((c) => c.file === file)?.name ?? file, parts: partsOfConfig(root, picks, (n) => car.own.get(n)), known: car.known } : null;
  } catch {
    return null;
  }
}
