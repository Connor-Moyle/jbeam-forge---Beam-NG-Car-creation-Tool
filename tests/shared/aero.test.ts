import { describe, expect, it } from 'vitest';
import { AERO_PRESETS, AUTO_AERO, partAero } from '../../src/shared/aero/aero';

describe('part aero', () => {
  it('Automatic gives wings their values and plain panels none', () => {
    expect(partAero('wing', undefined)).toEqual(AUTO_AERO.wing);
    expect(partAero('door_fl', undefined)).toBeNull();
    expect(partAero('wing', { aero: { mode: 'auto', lift: 1, stall: 0.3, drag: 1 } })).toEqual(AUTO_AERO.wing);
  });
  it('Automatic leaves a panel from the game as it is; Custom still changes it', () => {
    expect(partAero('wing', undefined, true)).toBeNull();
    expect(partAero('wing', { aero: { mode: 'custom', lift: 20, stall: 0.3, drag: 14 } }, true)).toEqual({ lift: 20, stall: 0.3, drag: 14 });
  });
  it('Custom uses its own numbers, even on a part type with no aero; None writes nothing', () => {
    expect(partAero('hood', { aero: { mode: 'custom', lift: 20, stall: 0.3, drag: 14 } })).toEqual({ lift: 20, stall: 0.3, drag: 14 });
    expect(partAero('wing', { aero: { mode: 'none', lift: 20, stall: 0.3, drag: 14 } })).toBeNull();
  });
  it('presets stay inside what the project format accepts', () => {
    for (const p of AERO_PRESETS) {
      expect(p.values.lift).toBeGreaterThanOrEqual(-200);
      expect(p.values.drag).toBeGreaterThanOrEqual(0);
      expect(p.values.stall).toBeGreaterThanOrEqual(0.05);
    }
  });
});
