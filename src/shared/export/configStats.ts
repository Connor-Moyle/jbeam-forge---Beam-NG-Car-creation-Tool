import type { Project, VehicleConfig } from '../project/schema';
import { effectiveRatios, setMass } from '../powertrain/edits';
import { engineOutput } from '../powertrain/output';
import { setWheels } from '../suspension/wheels';
import { engineSpecs, gearboxSpecs } from '../powertrain/specs';
import { DEFAULT_DRIVETRAIN, planDrivetrain, systemDevices } from '../powertrain/drivetrain';
import { includedParts, partsValue, slotChoices, type PcFile } from './configs';
import { axleTag, axleTags, engineSlotType, engineTags, gearboxSlotType, gearboxTags, type SuspensionSetData, type TaxonomyLookup } from './jbeam';

/**
 * What a configuration adds up to (fork), for the configurations manager and
 * the vehicle selector's info file: weight, power and torque, drivetrain,
 * gearbox, fuel and induction, and value.
 */

type Doc = Pick<Project, 'meta' | 'parts' | 'variables' | 'nodes'> & Partial<Pick<Project, 'axles' | 'assignments' | 'paints' | 'powertrain' | 'systems'>>;
type Sets = Readonly<Record<string, Pick<SuspensionSetData, 'parts' | 'root'>>>;

export interface ConfigStats {
  /** Node weights of everything on the car, kg (null when there's no structure yet). */
  weightKg: number | null;
  powerKw: number | null;
  torqueNm: number | null;
  /** Power to weight, kW per tonne. */
  kwPerTonne: number | null;
  engine: string | null;
  drivetrain: string | null;
  transmission: string | null;
  fuelType: string | null;
  induction: string | null;
  value: number;
}

/** The game's horsepower is the metric one. */
const PS_PER_KW = 1.35962;

/** A road car's wheel with its tyre, as the game builds it (the 200BX's weigh 27 kg each). */
const WHEEL_KG = 27;

const FUEL: Record<string, string> = { petrol: 'Gasoline', diesel: 'Diesel', electric: 'Electric' };

export function configStats(doc: Doc, tax: TaxonomyLookup, pc: PcFile, sets: Sets = {}): ConfigStats {
  const on = includedParts(doc, tax, pc, sets);
  let weight = doc.nodes.filter((n) => on.has(n.partId)).reduce((s, n) => s + n.weight, 0);
  const value = partsValue(doc, tax, pc);

  // The engine this configuration picks (the default one unless its slot says otherwise).
  const pt = doc.powertrain;
  let engine = pt?.engine ?? null;
  if (pt?.engine && pt.alternates?.length) {
    const chosen = pc.parts[engineSlotType(doc.meta.slug)];
    const tags = engineTags(pt);
    engine = [pt.engine, ...pt.alternates].find((e) => sets[e.setId] && chosen === `${doc.meta.slug}_${tags.get(e.sourceId)}_${sets[e.setId]!.root}`) ?? pt.engine;
  }
  let powerKw: number | null = null;
  let torqueNm: number | null = null;
  let fuelType: string | null = null;
  let induction: string | null = null;
  let engineName: string | null = null;
  const engineSet = engine ? sets[engine.setId] : undefined;
  if (engine && engineSet) {
    const root = engineSet.parts[engineSet.root];
    if (root) {
      const specs = engineSpecs(root, Object.values(engineSet.parts), `${engine.vehicle} ${engine.name}`);
      const out = engineOutput(engineSet.parts, engineSet.root, engine.edits);
      powerKw = out ? Math.round(out.power.kw) : null;
      torqueNm = out ? Math.round(out.torque.nm) : null;
      fuelType = FUEL[specs.fuel] ?? null;
      induction = specs.fuel === 'electric' ? null : specs.forcedInduction === 'turbo' ? 'Turbocharged' : specs.forcedInduction === 'supercharger' ? 'Supercharged' : 'Naturally aspirated';
      engineName = `${specs.layout}${specs.displacementL ? ` ${specs.displacementL.toFixed(1)} L` : ''}`;
    }
    weight += setMass(engineSet.parts);
  }
  let transmission: string | null = null;
  const boxTags = gearboxTags(pt);
  const box = [...(pt?.gearboxes ?? [])].find((g) => sets[g.setId] && pc.parts[gearboxSlotType(doc.meta.slug)] === `${doc.meta.slug}_${boxTags.get(g.sourceId)}_${sets[g.setId]!.root}`) ?? pt?.gearbox;
  const boxSet = box ? sets[box.setId] : undefined;
  if (box && boxSet) {
    const root = boxSet.parts[boxSet.root];
    if (root) {
      const specs = gearboxSpecs(root);
      const gears = box.edits.gearRatios ? effectiveRatios(boxSet.parts, boxSet.root, box.edits, box.tuning, {}).ratios.filter((r) => r > 0).length : specs.gears;
      transmission = specs.kind === 'CVT' ? 'CVT' : `${gears}-speed ${specs.kind}`;
    }
    weight += setMass(boxSet.parts);
  }
  // Axles this configuration fits (an axle slot left empty takes its suspension off).
  const axleSlots = slotChoices(doc, tax, sets).filter((s) => s.setPartIds);
  const fitted = (doc.axles ?? []).flatMap((a, index) => {
    // The suspension this configuration picks for the axle, where there are several.
    const tags = axleTags(a, index);
    const picked = [a.fitted, ...(a.alternates ?? [])].find((f) => f && sets[f.setId] && Object.values(pc.parts).includes(`${doc.meta.slug}_${tags.get(f.sourceId) ?? axleTag(index)}_${sets[f.setId]!.root}`)) ?? a.fitted;
    const set = picked ? sets[picked.setId] : undefined;
    const slot = axleSlots.find((s) => s.label === `${a.name} suspension`);
    if (!set || (slot && !pc.parts[slot.slotType])) return [];
    return [{ index, name: a.name, y: a.y, parts: set.parts, usual: (a.fitted && sets[a.fitted.setId]?.parts) || set.parts }];
  });
  // The game builds the wheels and tyres itself, so no part here lists their weight.
  for (const a of fitted) weight += setMass(a.parts) + setWheels(a.parts).length * WHEEL_KG;
  let drivetrain: string | null = null;
  if (fitted.length && (engineSet || boxSet)) {
    // As the car is driven with its usual parts: the mod is written that way, whatever an option could drive.
    const plan = planDrivetrain({ engine: engineSet?.parts ?? null, gearbox: (pt?.gearbox ? sets[pt.gearbox.setId]?.parts : undefined) ?? null, axles: fitted.map((a) => ({ ...a, parts: a.usual })), body: systemDevices(doc.systems) }, pt?.drivetrain ?? DEFAULT_DRIVETRAIN);
    const driven = plan.axles.filter((a) => a.driven);
    drivetrain = !driven.length ? null : driven.length > 1 && driven.some((a) => a.front) && driven.some((a) => !a.front) ? 'AWD' : driven.every((a) => a.front) && fitted.length > 1 ? 'FWD' : 'RWD';
  }
  const weightKg = weight > 0 ? Math.round(weight) : null;
  return {
    weightKg,
    powerKw,
    torqueNm,
    kwPerTonne: powerKw && weightKg ? Math.round((powerKw / weightKg) * 1000) : null,
    engine: engineName,
    drivetrain,
    transmission,
    fuelType,
    induction,
    value,
  };
}

/** The labels a configuration's info file gets: the user's where set, else worked out. */
export function configLabels(stats: ConfigStats, info: VehicleConfig['info']): Record<string, string | number | { min: number; max: number }> {
  const out: Record<string, string | number | { min: number; max: number }> = {};
  const put = (key: string, v: string | number | null | undefined) => {
    if (v !== null && v !== undefined && v !== '') out[key] = v;
  };
  put('Drivetrain', info?.drivetrain ?? stats.drivetrain);
  put('Transmission', info?.transmission ?? stats.transmission);
  put('Fuel Type', info?.fuelType ?? stats.fuelType);
  put('Induction Type', info?.induction ?? stats.induction);
  put('Power', stats.powerKw && Math.round(stats.powerKw * PS_PER_KW));
  put('Torque', stats.torqueNm);
  put('Weight', stats.weightKg);
  put('Weight/Power', stats.powerKw && stats.weightKg ? Math.round((stats.weightKg / (stats.powerKw * PS_PER_KW)) * 100) / 100 : null);
  if (info?.years) out.Years = info.years;
  put('Population', info?.population);
  return out;
}
