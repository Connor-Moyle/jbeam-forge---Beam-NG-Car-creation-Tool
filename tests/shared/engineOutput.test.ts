import { describe, expect, it } from 'vitest';
import { engineOutput } from '../../src/shared/powertrain/output';

const none = { fields: {} } as never;
const flat = (nm: number) => [['rpm', 'torque'], [0, nm], [8000, nm]];
const engine = (more: object = {}) => ({ slotType: 'engine', mainEngine: { torque: flat(200), maxRPM: 6000, friction: 10, dynamicFriction: 0.02, ...more } });

describe('what an engine puts out, as the game works it out', () => {
  it('is its curve less friction', () => {
    const out = engineOutput({ engine: engine() }, 'engine', none)!;
    expect(out.power.rpm).toBe(6000);
    expect(out.power.kw).toBeCloseTo(((200 - 10 - 0.02 * 628.3) * 628.3) / 1000, 0);
  });

  it('takes what the exhaust loses and an internals part changes', () => {
    const parts = { engine: engine({ dynamicFriction: 0 }), exhaust: { mainEngine: { torqueModExhaust: flat(-20) } }, internals: { mainEngine: { friction: '$*0.5', torqueModMult: flat(1.1) } } };
    expect(engineOutput(parts as never, 'engine', none)!.torque.nm).toBeCloseTo(200 * 1.1 - 20 - 5);
  });

  it('boosts with a turbocharger up to its wastegate', () => {
    const parts = { engine: engine({ dynamicFriction: 0, friction: 0, turbocharger: 'turbocharger' }), turbo: { turbocharger: { pressurePSI: [[0, 0], [300, 20]], engineDef: [[0, 1, 1], [8000, 1, 1]], wastegateStart: 10, wastegateLimit: 10 } } };
    expect(engineOutput(parts as never, 'engine', none)!.torque.nm).toBeCloseTo(200 * (1 + 0.0000087 * 10 * 6894.757), 0);
  });

  it('keeps to the rev limit set in the app', () => {
    const out = engineOutput({ engine: engine() }, 'engine', { fields: { 'engine/mainEngine/maxRPM': 4000 } } as never)!;
    expect(out.power.rpm).toBe(4000);
  });
});
