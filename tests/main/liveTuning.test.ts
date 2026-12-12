import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lauxlib, lua, lualib, to_jsstring, to_luastring } from 'fengari';
import { describe, expect, it } from 'vitest';
import { STOCK_TUNE, TUNE_SLIDERS, tuneNote, type Tune } from '../../src/shared/ingame/tune';

/** The car's side of live tuning (jbeamForgeProbe.lua), run against a stand-in for the game's car. */

const probe = readFileSync(join(import.meta.dirname, '..', '..', 'ingame', 'mod', 'lua', 'vehicle', 'extensions', 'jbeamForgeProbe.lua'), 'utf8');

const CAR = `
  log_, said = {}, nil
  local function note(...) local t = {...} for i = 1, #t do t[i] = string.format(type(t[i]) == 'number' and '%.4g' or '%s', t[i]) end log_[#log_ + 1] = table.concat(t, ' ') end
  obj = {
    setBeamSpringDamp = function(_, cid, s, d) note('spring', cid, s, d) end,
    setBeamLengthRefRatio = function(_, cid, r) note('length', cid, r) end,
    setBoundedBeamDamp = function(_, cid, a, b) note('damp', cid, a, b) end,
    getBeamRestLength = function() return 0.5 end,
    queueGameEngineLua = function(_, s) said = s end,
  }
  function serialize(t) local o = {} for k, x in pairs(t) do o[#o + 1] = k .. '=' .. tostring(x) end table.sort(o) return table.concat(o, ',') end
  engine = {outputTorqueState = 1}
  powertrain = {getDevice = function() return engine end}
  electrics = {values = {}} wheels = {} hydros = {}
  v = {data = {beams = {
    [0] = {partOrigin = 'car_strut_F', beamSpring = 26000, beamDamp = 0, beamPrecompression = 1.5},
    [1] = {partOrigin = 'car_shock_F', beamSpring = 0, beamDamp = 4000, beamDampRebound = 6000, beamType = 2},
    [2] = {partOrigin = 'car_body', beamSpring = 30000, beamDamp = 10, beamPrecompression = 1.5},
    [3] = {partOrigin = 'car_suspension_F', beamSpring = 9001000, beamDamp = 100},
    [4] = {partOrigin = 'car_suspension_F', beamSpring = 0, beamDamp = 100, beamType = 2},
    [5] = {partOrigin = 'car_steering_suspension', beamSpring = 20000, beamDamp = 0, beamPrecompression = 1.2},
  }}}
`;

function car() {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const run = (code: string): string => {
    if (lauxlib.luaL_loadstring(L, to_luastring(code)) !== lua.LUA_OK || lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
    const s = lua.lua_tostring(L, -1);
    // left on the stack: a handful of short strings per test
    return s ? to_jsstring(s) : '';
  };
  run(CAR);
  run(`M = (function() ${probe}\nend)()`);
  return {
    tune: (t: Partial<Tune>) => {
      const s = { ...STOCK_TUNE, ...t };
      run(`log_ = {} M.tune({spring = ${s.spring}, damper = ${s.damper}, height = ${s.height}, power = ${s.power}})`);
      return run(`table.sort(log_) return table.concat(log_, '; ')`);
    },
    run,
  };
}

describe('live tuning', () => {
  it('takes the springs and dampers of the suspension, and leaves the body, arms and steering alone', () => {
    const c = car();
    expect(c.tune({ spring: 2, damper: 0.5, height: 50 })).toBe('damp 1 2000 3000; length 0 1.1; spring 0 52000 0');
    expect(c.run('return said')).toContain('dampers=1,engine=true,springs=1');
  });

  it('works from stock each time: back to 1 is back exactly', () => {
    const c = car();
    c.tune({ spring: 4, damper: 4, height: 200, power: 5 });
    expect(c.run('return engine.outputTorqueState')).toBe('5.0');
    expect(c.tune({})).toBe('damp 1 4000 6000; length 0 1; spring 0 26000 0');
    expect(Number(c.run('return engine.outputTorqueState'))).toBe(1);
  });

  it('a damaged engine keeps its damage under the tune, and a reset puts the tune on the mended one', () => {
    const c = car();
    c.tune({ power: 2 });
    c.run('engine.outputTorqueState = engine.outputTorqueState * 0.5');
    c.tune({ power: 4 });
    expect(Number(c.run('return engine.outputTorqueState'))).toBe(2);
    c.run('engine.outputTorqueState = 1 M.onReset()');
    expect(Number(c.run('return engine.outputTorqueState'))).toBe(4);
  });

  it('no engine, or a number that isn’t one, does no harm', () => {
    const c = car();
    c.run('engine = nil');
    c.tune({ height: 1e9, power: 0 });
    expect(c.run('return said')).toContain('engine=false');
    expect(tuneNote({ springs: 2, dampers: 2, engine: false })).toContain('its engine');
    expect(tuneNote({ springs: 2, dampers: 2, engine: true })).toBeNull();
  });

  it('every slider goes both ways from stock', () => {
    for (const s of TUNE_SLIDERS) {
      expect(s.min).toBeLessThan(STOCK_TUNE[s.id]);
      expect(s.max).toBeGreaterThan(STOCK_TUNE[s.id]);
    }
  });
});
