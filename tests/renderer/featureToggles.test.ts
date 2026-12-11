import { describe, expect, it } from 'vitest';
import { FEATURES, FEATURE_IDS, FEATURE_PRESETS, featureHidden, featurePresetOf, panelHidden, workspaceHidden } from '@shared/appFeatures';
import { PresetIdSchema } from '@shared/layout-schema';
import { PROPERTY_TABS } from '@renderer/shell/propertyTabs';

describe('feature toggles', () => {
  it('every feature has an entry, and owns only real workspaces and tabs', () => {
    expect(FEATURES.map((f) => f.id).sort()).toEqual([...FEATURE_IDS].sort());
    for (const f of FEATURES) {
      for (const w of f.workspaces) expect(PresetIdSchema.safeParse(w).success, `${f.id}: ${w}`).toBe(true);
      for (const t of f.tabs) expect((PROPERTY_TABS as readonly string[]).includes(t), `${f.id}: ${t}`).toBe(true);
    }
  });

  it('the Parts and JBeam workspaces and the Inspector can never be switched off', () => {
    const all = [...FEATURE_IDS];
    expect(workspaceHidden(all, 'modelling')).toBe(false);
    expect(workspaceHidden(all, 'jbeam')).toBe(false);
    expect(panelHidden(all, 'inspector')).toBe(false);
  });

  it('hiding a feature hides its workspace, tabs and panels', () => {
    expect(workspaceHidden(['suspension'], 'suspension')).toBe(true);
    expect(panelHidden(['suspension'], 'suspension')).toBe(true);
    expect(panelHidden(['paints'], 'skins')).toBe(true);
    expect(workspaceHidden([], 'suspension')).toBe(false);
    expect(featureHidden(['ai'], 'ai')).toBe(true);
    expect(featureHidden(undefined, 'ai')).toBe(false);
  });

  it('JBeam only keeps the jbeam tools: parts, nodes and beams, hinges and testing', () => {
    const jbeam = FEATURE_PRESETS.find((p) => p.id === 'jbeam')!.hidden;
    expect(workspaceHidden(jbeam, 'moving')).toBe(false);
    expect(workspaceHidden(jbeam, 'testing')).toBe(false);
    for (const w of ['model', 'materials', 'suspension', 'engine', 'sound', 'triggers', 'scripts']) expect(workspaceHidden(jbeam, w), w).toBe(true);
    expect(featurePresetOf(jbeam)).toBe('jbeam');
    expect(featurePresetOf([])).toBe('everything');
    expect(featurePresetOf(['ai'])).toBe(null);
  });
});
