import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lauxlib, lua, lualib, to_jsstring, to_luastring } from 'fengari';
import { describe, expect, it } from 'vitest';

/** The in-game checks, one after another (jbeamForge.lua), run against a stand-in for the game. */

const extension = readFileSync(join(import.meta.dirname, '..', '..', 'ingame', 'mod', 'lua', 'ge', 'extensions', 'jbeamForge.lua'), 'utf8');

const GAME = `
  sent, done_, poles, homes = {}, nil, 0, 0
  local function enc(x)
    if type(x) ~= 'table' then return type(x) == 'string' and '"' .. x .. '"' or tostring(x) end
    local k = {} for i in pairs(x) do k[#k + 1] = tostring(i) end table.sort(k)
    for i, n in ipairs(k) do k[i] = '"' .. n .. '":' .. enc(x[n] == nil and x[tonumber(n)] or x[n]) end
    return '{' .. table.concat(k, ',') .. '}'
  end
  jsonEncode = enc
  jsonDecode = function(s) return load('return ' .. s)() end
  jsonWriteFile = function() end
  jsonReadFile = function() end
  log = function() end
  local V = {}
  V.__index = V
  V.__add = function(a, b) return vec3(a.x + b.x, a.y + b.y, a.z + b.z) end
  V.__mul = function(a, n) return vec3(a.x * n, a.y * n, a.z * n) end
  V.normalize = function() end
  vec3 = function(x, y, z) return setmetatable({x = x, y = y, z = z}, V) end
  quat = function() return {} end
  local car = {
    getID = function() return 7 end, getJBeamFilename = function() return 'car' end,
    getPosition = function() return vec3(0, 0, 0) end, getRotation = function() return {} end,
    getDirectionVector = function() return vec3(0, -1, 0) end, setPositionNoPhysicsReset = function() end,
    queueLuaCommand = function(_, s) sent[#sent + 1] = s:match('jbeamForgeProbe%.(%w+)') end,
  }
  here = car
  getPlayerVehicle = function() return here end
  getMissionFilename = function() return '/levels/autotest/info.json' end
  be = {getObjectByID = function() return {delete = function() poles = poles - 1 end} end, enterVehicle = function() end, getPlayerVehicle = function() return here end}
  core_vehicles = {spawnNewVehicle = function() poles = poles + 1 return {getID = function() return 9 end} end}
  core_vehicle_manager = {getPlayerVehicleData = function() return {config = {partConfigFilename = 'vehicles/car/car.pc'}} end}
  spawn = {safeTeleport = function() homes = homes + 1 end}
  guihooks = {trigger = function(_, e) if e.event == 'checks' then done_ = e.payload end end}
  FS = {findFiles = function() return {} end, fileExists = function() return false end, directoryExists = function() return false end}
  extensions = {}
  ColorF, ColorI = function() return {} end, function() return {} end
`;

function game() {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const run = (code: string): string => {
    if (lauxlib.luaL_loadstring(L, to_luastring(code)) !== lua.LUA_OK || lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
    const s = lua.lua_tostring(L, -1);
    return s ? to_jsstring(s) : '';
  };
  run(GAME);
  run(`M = (function() ${extension}\nend)()`);
  return {
    run,
    start: (req: string) => run(`return M.call('vehicle:checks', [[${req}]])`),
    /** Seconds of game time, a tenth at a time; the car answers each check it is asked for, except the `silent` ones. */
    pass: (seconds: number, silent = '') =>
      run(`for i = 1, ${seconds * 10} do
        M.onUpdate(0.1, 0.1, 0.1)
        local asked = sent[#sent]
        if asked and not (answered or {})[#sent] then
          answered = answered or {} answered[#sent] = true
          local name = asked:gsub('Check$', '')
          if name ~= '${silent}' then M.onCheck(name, {pass = true}) end
        end
      end`),
    sent: () => run(`return table.concat(sent, ' ')`),
  };
}

describe('the checks in game', () => {
  it('run one after another, each from where the car stood, and take the pole away again', () => {
    const g = game();
    expect(g.start('{}')).toContain('"ok":true');
    g.pass(40);
    expect(g.sent()).toBe('doorsCheck ramsCheck dropCheck skidpadCheck poleCheck');
    expect(g.run('return done_.finished')).toBe('done');
    expect(g.run('return tostring(homes)')).toBe('3');
    expect(g.run('return tostring(poles)')).toBe('0');
  });

  it('wait for a car that is still arriving', () => {
    const g = game();
    g.start('{wait = 6, only = {"doors"}}');
    g.pass(5);
    expect(g.sent()).toBe('');
    g.pass(5);
    expect(g.sent()).toBe('doorsCheck');
    expect(g.run('return done_.finished')).toBe('done');
  });

  it('one that never answers does not stop the others', () => {
    const g = game();
    g.start('{only = {"rams", "drop"}}');
    g.pass(70, 'rams');
    expect(g.sent()).toBe('ramsCheck dropCheck');
    expect(g.run('return done_.checks.rams.error')).toBe('never answered');
    expect(g.run('return tostring(done_.checks.drop.pass)')).toBe('true');
  });

  it('end when the car goes away', () => {
    const g = game();
    g.start('{only = {"rams"}}');
    g.run('here = nil currentVehicle = nil core_vehicle_manager.getPlayerVehicleData = function() end');
    g.pass(5);
    expect(g.run('return done_.finished')).toBe('the car is gone');
  });
});
