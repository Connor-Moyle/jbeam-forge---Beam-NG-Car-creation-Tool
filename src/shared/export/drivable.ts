import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import GAME_VARIABLES from './gameVariables.json';

/**
 * What a car's own main part must provide for the game's parts it borrows. A game car declares its
 * drive controller, fuel tanks and some tuning variables in its body and main parts, which a mod
 * never brings: without them a borrowed engine has no controller ("No main controller found") and
 * no fuel, and formulas using $brakestrength and the like fail. This looks at every part written
 * and adds to the main part only what nothing else defines.
 */

export interface MainAdditions {
  controller: JbeamValue[][] | null;
  energyStorage: JbeamValue[][] | null;
  /** Storage name → its settings section. */
  storages: Record<string, JbeamObject>;
  /** Variables table rows to add. */
  variables: JbeamValue[][];
  /** Variables used but defined nowhere, not even in the game's own parts (given a neutral default). */
  unknownVariables: string[];
}

const TABLE = GAME_VARIABLES as unknown as Record<string, JbeamValue[]>;

function walk(v: JbeamValue | undefined, visit: (key: string, value: JbeamValue) => void): void {
  // Table cells too: the Hopper's rear shock uses $bp_2MC_F in its rows, and that was missed.
  if (Array.isArray(v))
    for (const x of v) {
      if (!Array.isArray(x) && !isJbeamObject(x)) visit('', x);
      walk(x, visit);
    }
  else if (isJbeamObject(v))
    for (const [k, x] of Object.entries(v)) {
      visit(k, x);
      walk(x, visit);
    }
}

/**
 * Whether an expression copes with this variable having no value: it's only compared for being
 * equal to something ("$disable == 1") or asked as yes-or-no ("$on and 1 or 0"). Giving it one
 * would change the answer: a lamp asking "$disable == 1" went out for good when it was set to 1.
 */
function fineUnset(text: string, at: number, length: number): boolean {
  if (!text.startsWith('$=')) return false;
  const before = text.slice(2, at);
  const after = text.slice(at + length);
  if (/^\s*[=~]=/.test(after) || /[=~]=\s*$/.test(before)) return true;
  return /(^|[(,]|\band|\bor|\bnot)\s*$/.test(before) && (/\bnot\s*$/.test(before) || /^\s*(and|or)\b/.test(after));
}

/** The tanks and batteries a car's own systems hold, by what is in them. */
export function ownStorages(systems: readonly { off?: boolean | undefined; sections: Readonly<Record<string, unknown>> }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { off, sections } of systems) {
    if (off || !Array.isArray(sections.energyStorage)) continue;
    for (const r of (sections.energyStorage as JbeamValue[]).slice(1)) {
      const name = Array.isArray(r) ? r[1] : undefined;
      const section = typeof name === 'string' ? (sections[name] as JbeamValue | undefined) : undefined;
      if (typeof name === 'string' && isJbeamObject(section) && typeof section.energyType === 'string') out.set(section.energyType, [...(out.get(section.energyType) ?? []), name]);
    }
  }
  return out;
}

/**
 * Has a borrowed engine run from the tank the car already has. The Bolide's asks for a left and a right one:
 * the 200BX got both, full, beside its own, whichever engine was fitted. True when something changed.
 */
export function drawFrom(part: JbeamObject, tanks: ReadonlyMap<string, readonly string[]>): boolean {
  const all = new Set([...tanks.values()].flat());
  let changed = false;
  for (const [key, section] of Object.entries(part)) {
    if (!isJbeamObject(section) || typeof section.requiredEnergyType !== 'string') continue;
    const said = section.energyStorage;
    const names = typeof said === 'string' ? [said] : Array.isArray(said) ? said.filter((n): n is string => typeof n === 'string') : ['mainTank'];
    const own = tanks.get(section.requiredEnergyType);
    if (!own?.length || names.some((n) => all.has(n))) continue;
    part[key] = { ...section, energyStorage: [...own] };
    changed = true;
  }
  return changed;
}

/** The fuel the car carries when the project doesn't say (litres). */
export const DEFAULT_FUEL_L = 60;

export function mainAdditions(texts: readonly string[], hasEngine: boolean, fuelL = DEFAULT_FUEL_L): MainAdditions {
  const parts: JbeamObject[] = [];
  for (const t of texts) {
    try {
      const v = parseJbeam(t).value;
      if (isJbeamObject(v)) for (const p of Object.values(v)) if (isJbeamObject(p)) parts.push(p);
    } catch {
      /* our own writer's output: a parse failure shows in the game's log */
    }
  }

  // The drive controller: one vehicleController for the whole car.
  let hasController = false;
  for (const p of parts) if (Array.isArray(p.controller) && p.controller.some((r) => Array.isArray(r) && r[0] === 'vehicleController')) hasController = true;

  // Fuel and batteries: what the engines and motors ask for, less what some part already holds.
  const wanted = new Map<string, string>(); // storage name → energy type
  const asked: { names: string[]; type: string }[] = [];
  const defined = new Set<string>();
  for (const p of parts) {
    if (Array.isArray(p.energyStorage)) for (const r of p.energyStorage.slice(1)) if (Array.isArray(r) && typeof r[1] === 'string') defined.add(r[1]);
    for (const section of Object.values(p)) {
      if (!isJbeamObject(section) || typeof section.requiredEnergyType !== 'string') continue;
      const names = typeof section.energyStorage === 'string' ? [section.energyStorage] : Array.isArray(section.energyStorage) ? section.energyStorage.filter((n): n is string => typeof n === 'string') : ['mainTank'];
      asked.push({ names, type: section.requiredEnergyType });
    }
  }
  // An engine names every tank it could draw on (the 200BX's: main and auxiliary). With one of them on the car it has what it needs.
  for (const { names, type } of asked) if (!names.some((n) => defined.has(n))) for (const n of names) if (!wanted.has(n)) wanted.set(n, type);
  const missing = [...wanted].filter(([n]) => !defined.has(n));
  const storages: Record<string, JbeamObject> = {};
  const storageRows: JbeamValue[][] = [];
  const electricCount = missing.filter(([, t]) => t === 'electricEnergy').length;
  const fuelCount = missing.length - electricCount;
  for (const [name, type] of missing) {
    if (type === 'electricEnergy') {
      storageRows.push(['electricBattery', name]);
      storages[name] = { energyType: type, batteryCapacity: Math.round(60 / electricCount), startingCapacity: '$fuel' };
    } else {
      storageRows.push(['fuelTank', name]);
      // Fuel catches fire with the engine's fuel group, as the game's tanks do.
      storages[name] = { energyType: type, fuelCapacity: Math.round(fuelL / fuelCount), startingFuelCapacity: '$fuel', fuel: { '[engineGroup]:': ['fuel'] } };
    }
  }

  // Variables: every $name used, less those some part defines.
  const definedVars = new Set<string>();
  const used = new Set<string>();
  // Variables a part asks "is it set at all" ($trackwidth_R == nil): they must stay unset, or the
  // part takes the other branch (the Barstow's rear wheels went from 0.25 m out to 1 m).
  const nilChecked = new Set<string>();
  for (const p of parts) {
    if (Array.isArray(p.variables)) for (const r of p.variables.slice(1)) if (Array.isArray(r) && typeof r[0] === 'string') definedVars.add(r[0]);
    walk(p, (key, value) => {
      // Slot-level variables ({"variables": {"$posX": …}}) are defined where they're used.
      if (key === 'variables' && isJbeamObject(value)) for (const k of Object.keys(value)) definedVars.add(k);
      if (typeof value !== 'string') return;
      // "$components.x" is the game's own table of components, never a variable to set.
      for (const m of value.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)) if (m[1] !== 'components' && !fineUnset(value, m.index, m[0].length)) used.add(`$${m[1]}`);
      for (const m of value.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)\s*[=~]=\s*nil|nil\s*[=~]=\s*\$([A-Za-z_][A-Za-z0-9_]*)/g)) nilChecked.add(`$${m[1] ?? m[2]}`);
    });
  }
  for (const name of nilChecked) used.delete(name);
  if (missing.length) used.add('$fuel');
  const variables: JbeamValue[][] = [];
  const unknownVariables: string[] = [];
  for (const name of [...used].sort()) {
    if (definedVars.has(name)) continue;
    const known = name === '$fuel' && electricCount && !fuelCount ? ['range', 'kWh', 'Chassis', 60, 0, 60, 'Battery Level', 'Initial battery charge'] : name === '$fuel' ? ['range', 'L', 'Chassis', Math.round(fuelL / Math.max(1, fuelCount)), 0, Math.round(fuelL / Math.max(1, fuelCount)), 'Fuel Volume', 'Initial fuel volume'] : TABLE[name];
    if (known) variables.push([name, ...known]);
    else {
      unknownVariables.push(name);
      variables.push([name, 'range', '', 'Other', 1, 0, 2, name.slice(1), 'Used by a part from the game; set here so it has a value']);
    }
  }

  return {
    controller: hasEngine && !hasController ? [['fileName'], ['vehicleController', {}]] : null,
    energyStorage: storageRows.length ? [['type', 'name'], ...storageRows] : null,
    storages,
    variables,
    unknownVariables,
  };
}
