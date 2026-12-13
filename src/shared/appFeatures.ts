/**
 * The parts of the app a user can switch off (Settings → Features): each hides its workspace tabs,
 * its tabs in the Properties column and its toolbar buttons, so the app shows only what they use.
 * Parts, the JBeam workspace, the Inspector, the 3D view and Export are always there.
 */

export const FEATURE_IDS = ['modelling', 'materials', 'paints', 'suspension', 'powertrain', 'sound', 'moving', 'systems', 'triggers', 'scripts', 'testing', 'configs', 'extras', 'objects', 'reference', 'ai'] as const;

export type FeatureId = (typeof FEATURE_IDS)[number];

export interface Feature {
  id: FeatureId;
  label: string;
  hint: string;
  /** Workspace tabs it owns (PresetId). */
  workspaces: readonly string[];
  /** Tabs of the Properties column it owns (PropertyTab). */
  tabs: readonly string[];
  /** Other dock panels it owns (PanelId). */
  panels: readonly string[];
}

export const FEATURES: readonly Feature[] = [
  { id: 'modelling', label: 'Modelling', hint: 'Reshape meshes point by point: move, extrude, fill, flip.', workspaces: ['model'], tabs: [], panels: ['modelling'] },
  { id: 'materials', label: 'Materials', hint: 'The material editor, library and texture tools.', workspaces: ['materials'], tabs: ['materials'], panels: ['materials'] },
  { id: 'paints', label: 'Paints and skins', hint: 'Factory paints, the paint brush and the skin studio.', workspaces: [], tabs: ['paints', 'skins'], panels: ['paints', 'skins'] },
  { id: 'suspension', label: 'Suspension', hint: 'Axles, and suspensions from the game’s cars.', workspaces: ['suspension'], tabs: ['suspension'], panels: ['suspension'] },
  { id: 'powertrain', label: 'Engine and gearbox', hint: 'Engines, gearboxes, the engine designer and drivelines.', workspaces: ['engine'], tabs: ['powertrain'], panels: ['powertrain'] },
  { id: 'sound', label: 'Sound', hint: 'Engine voice, gear whine, horn and latch sounds.', workspaces: ['sound'], tabs: ['sound'], panels: ['sound'] },
  { id: 'moving', label: 'Moving parts', hint: 'Hinges, latches and animated parts (needles, wheels, wipers).', workspaces: ['moving'], tabs: [], panels: ['moving-parts', 'moving-part'] },
  { id: 'systems', label: 'Systems', hint: 'Couplers, powertrain devices, controllers, tanks and every other section the game has.', workspaces: ['systems'], tabs: [], panels: ['systems', 'system'] },
  { id: 'triggers', label: 'Triggers', hint: 'Clickable spots in the game: door handles, switches.', workspaces: ['triggers'], tabs: [], panels: ['triggers', 'trigger'] },
  { id: 'scripts', label: 'Scripts', hint: 'Lua vehicle scripts from templates or your own code.', workspaces: ['scripts'], tabs: [], panels: ['scripts', 'script', 'script-test'] },
  { id: 'testing', label: 'Testing', hint: 'Test Mode: the physics sandbox, drop tests and crash tests.', workspaces: ['testing'], tabs: [], panels: ['test-results'] },
  { id: 'configs', label: 'Configurations', hint: 'The versions of the car players pick from.', workspaces: [], tabs: ['configs'], panels: ['configs'] },
  { id: 'extras', label: 'Extras', hint: 'Plates, tow hitch, nitrous, aero and the game’s global slots.', workspaces: [], tabs: ['features'], panels: ['features'] },
  { id: 'objects', label: 'Objects library', hint: 'Ready-made parts to drop onto the car.', workspaces: [], tabs: ['objects'], panels: ['objects'] },
  { id: 'reference', label: 'Reference car', hint: 'A car from the game beside yours, to size against.', workspaces: [], tabs: ['reference'], panels: ['reference'] },
  { id: 'ai', label: 'AI mode', hint: 'Hand names, prices, weights and more to an AI you use.', workspaces: [], tabs: [], panels: [] },
];

/** One click sets of features. */
export const FEATURE_PRESETS: { id: string; label: string; hint: string; hidden: readonly FeatureId[] }[] = [
  { id: 'everything', label: 'Everything', hint: 'Every tool JBeam Forge has.', hidden: [] },
  {
    id: 'jbeam',
    label: 'JBeam only',
    hint: 'A standalone jbeam tool: bring in your model, generate and edit the jbeam, test it, export only the jbeam, and finish the rest in Blender.',
    hidden: ['modelling', 'materials', 'paints', 'suspension', 'powertrain', 'sound', 'triggers', 'scripts', 'configs', 'extras', 'objects', 'reference', 'ai'],
  },
];

/** Which preset a set of hidden features is, if any. */
export function featurePresetOf(hidden: readonly string[]): string | null {
  const set = new Set(hidden);
  return FEATURE_PRESETS.find((p) => p.hidden.length === set.size && p.hidden.every((h) => set.has(h)))?.id ?? null;
}

function owners(hidden: readonly string[]): Feature[] {
  const set = new Set(hidden);
  return FEATURES.filter((f) => set.has(f.id));
}

export function workspaceHidden(hidden: readonly string[] | undefined, workspace: string): boolean {
  return !!hidden?.length && owners(hidden).some((f) => f.workspaces.includes(workspace));
}

export function panelHidden(hidden: readonly string[] | undefined, panel: string): boolean {
  return !!hidden?.length && owners(hidden).some((f) => f.tabs.includes(panel) || f.panels.includes(panel));
}

export function featureHidden(hidden: readonly string[] | undefined, id: FeatureId): boolean {
  return !!hidden?.includes(id);
}
