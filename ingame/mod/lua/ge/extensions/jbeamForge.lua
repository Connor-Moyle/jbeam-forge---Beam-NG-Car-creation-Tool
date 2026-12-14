-- JBeam Forge inside BeamNG.drive.
--
-- F10 opens JBeam Forge over the game, the way F11 opens the World Editor. The screens are the
-- same JBeam Forge as the desktop app (ui/ui-vue/mods/jbeamForge). This side does what only the
-- game can: the car being driven and its configuration, files in the user folder, drawing a
-- structure in the world, and spawning and testing cars in the game's own physics.
--
-- The screens call M.call(channel, json) and get JSON back: {ok = true, value = …} or
-- {ok = false, error = {message = …}}.

local M = {}

local ROUTE = 'jbeamForge'
local STORE = '/settings/jbeamForge/'
local logTag = 'jbeamForge'

local isOpen = false
-- A structure to draw in the world (vehicle space, metres), or nil.
local overlay = nil

-- ---------------------------------------------------------------- helpers

local function ok(value)
  return jsonEncode({ok = true, value = value})
end

local function fail(message)
  return jsonEncode({ok = false, error = {message = tostring(message)}})
end

-- A path the screens may read (anything in the game's file system) or write (only our own
-- folders: settings/jbeamForge and mods/unpacked/jbeam_forge_*).
local function cleanPath(path, writable)
  if type(path) ~= 'string' or path == '' then return nil end
  path = path:gsub('\\', '/')
  if path:find('%.%.') then return nil end
  if path:sub(1, 1) ~= '/' then path = '/' .. path end
  -- Writes: its settings, the mods it installs, and Save .zip / JBeam only (a folder per mod, outside mods/).
  if writable and not (path:find('^/settings/jbeamForge/') or path:find('^/mods/unpacked/jbeam_forge_[%w_%-]+/') or path:find('^/jbeam_forge_exports/[%w_%-]+/')) then return nil end
  return path
end

local B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
local B64INDEX = {}
for i = 1, #B64 do B64INDEX[B64:byte(i)] = i - 1 end

local function b64encode(data)
  local out = {}
  local n = #data
  for i = 1, n, 3 do
    local a, b, c = data:byte(i, i + 2)
    local v = a * 65536 + (b or 0) * 256 + (c or 0)
    local c1 = bit.rshift(v, 18) % 64
    local c2 = bit.rshift(v, 12) % 64
    local c3 = bit.rshift(v, 6) % 64
    local c4 = v % 64
    out[#out + 1] = B64:sub(c1 + 1, c1 + 1) .. B64:sub(c2 + 1, c2 + 1) .. (b and B64:sub(c3 + 1, c3 + 1) or '=') .. (c and B64:sub(c4 + 1, c4 + 1) or '=')
  end
  return table.concat(out)
end

local function b64decode(text)
  text = text:gsub('[^%w%+/=]', '')
  local out = {}
  for i = 1, #text, 4 do
    local a, b, c, d = text:byte(i, i + 3)
    local v = (B64INDEX[a] or 0) * 262144 + (B64INDEX[b] or 0) * 4096 + (B64INDEX[c] or 0) * 64 + (B64INDEX[d] or 0)
    local s = string.char(bit.rshift(v, 16) % 256)
    if c and c ~= 61 then s = s .. string.char(bit.rshift(v, 8) % 256) end
    if d and d ~= 61 then s = s .. string.char(v % 256) end
    out[#out + 1] = s
  end
  return table.concat(out)
end

local function utf8char(cp)
  if cp < 0x80 then return string.char(cp) end
  if cp < 0x800 then return string.char(0xC0 + bit.rshift(cp, 6), 0x80 + cp % 64) end
  if cp < 0x10000 then return string.char(0xE0 + bit.rshift(cp, 12), 0x80 + bit.rshift(cp, 6) % 64, 0x80 + cp % 64) end
  return string.char(0xF0 + bit.rshift(cp, 18), 0x80 + bit.rshift(cp, 12) % 64, 0x80 + bit.rshift(cp, 6) % 64, 0x80 + cp % 64)
end

-- The screens send JSON with everything past ASCII as \uXXXX (the UI can't pass other characters
-- to Lua safely), and the game's JSON reader doesn't read those escapes: make them UTF-8 first.
local function unescapeUnicode(json)
  if not json:find('\\u', 1, true) then return json end
  json = json:gsub('(\\+)u[dD]([89abAB]%x%x)\\u[dD]([c-fC-F]%x%x)', function(slashes, hi, lo)
    if #slashes % 2 == 0 then return nil end
    local cp = 0x10000 + (tonumber('d' .. hi, 16) - 0xD800) * 1024 + (tonumber('d' .. lo, 16) - 0xDC00)
    return slashes:sub(2) .. utf8char(cp)
  end)
  return (json:gsub('(\\+)u(%x%x%x%x)', function(slashes, hex)
    if #slashes % 2 == 0 then return nil end
    return slashes:sub(2) .. utf8char(tonumber(hex, 16))
  end))
end

local function readBinary(path)
  local f = io.open(path, 'rb')
  if not f then return nil end
  local data = f:read('*all')
  f:close()
  return data
end

local function writeBinary(path, data)
  local dir = path:match('^(.*)/[^/]*$')
  if dir and dir ~= '' and not FS:directoryExists(dir) then FS:directoryCreate(dir, true) end
  local f = io.open(path, 'wb')
  if not f then return false end
  f:write(data)
  f:close()
  return true
end

-- ---------------------------------------------------------------- the car being driven

local function vec(p)
  if not p then return nil end
  return {p.x, p.y, p.z}
end

-- What else a beam says goes over too, whatever it is: without its boundZone a door's detent pushed over the whole
-- swing, without its longBoundRange a hood flew past its stop. These are its own columns, or the export's to say.
local BEAM_SAID = {}
for _, k in ipairs({'cid', 'id1', 'id2', 'id3', 'partName', 'partOrigin', 'partPath', 'slotType', 'optional', 'firstGroup', 'beamSpring', 'beamDamp', 'beamStrength', 'beamDeform', 'beamType',
  'beamPrecompression', 'beamLongBound', 'beamShortBound', 'beamLimitSpring', 'beamLimitDamp', 'breakGroup', 'disable',
  -- The whole car's, which the game leaves on every row after them.
  'skinName', 'globalSkin', 'licenseplateFormat', 'licenseplate_path'}) do BEAM_SAID[k] = true end

-- And a node or a triangle: what touches what, how it burns and grips, and which triangles are only there for the air.
local NODE_EXTRAS = {'frictionCoef', 'slidingFrictionCoef', 'nodeMaterial', 'staticCollision', 'dragCoef', 'chemEnergy', 'burnRate', 'flashPoint', 'smokePoint', 'specHeat', 'selfIgnitionCoef',
  -- And what locks to what: a semi's tail lights hang on its frame by these alone, and fell off the copy without them.
  'tag', 'couplerTag', 'couplerStrength', 'couplerRadius', 'couplerStartRadius', 'couplerLockRadius', 'couplerLatchSpeed', 'couplerLock', 'couplerWeld', 'couplerTargets', 'breakGroup',
  'vaporPoint', 'conductionRadius', 'baseTemp', 'containerBeam', 'isExhaust', 'surfaceCoef', 'noLoadCoef', 'fullLoadCoef', 'loadSensitivitySlope', 'softnessCoef', 'treadCoef',
  -- How the exhaust sounds and bangs along its length: without these a copy's silencer silenced nothing.
  'exhaustAudioMufflingCoef', 'exhaustAudioGainChange', 'exhaustAudioOpennessCoef', 'afterFireAudioCoef', 'afterFireVisualCoef', 'afterFireVolumeCoef', 'afterFireMufflingCoef',
  -- What the engine wets, burns and heats; what a knock on it sounds like; what a trailer's plug passes on.
  'engineGroup', 'selfIgnition', 'vkTag', 'cargoGroup', 'impactGenericEvent', 'impactMetalEvent', 'impactPlasticEvent', 'breakGenericEvent', 'breakGroupType', 'importElectrics', 'importInputs', 'fixed'}
local TRI_EXTRAS = {'triangleType', 'groundModel', 'dragCoef', 'liftCoef', 'skinDragCoef', 'stallAngle', 'externalCollisionBias', 'breakGroup',
  -- The air in the ATV's floats.
  'pressureGroup', 'pressurePSI'}

-- A setting that's a list of names (a beam in two break groups at once), as a list; nil for any other table.
local function namesIn(x)
  if type(x) ~= 'table' then return nil end
  local out = {}
  for _, s in pairs(x) do
    if type(s) ~= 'string' or #s > 200 or #out >= 64 then return nil end
    if s ~= '' then out[#out + 1] = s end
  end
  table.sort(out)
  return #out > 0 and out or nil
end

local function extrasOf(row, keys)
  local out = nil
  for _, k in ipairs(keys) do
    local x = row[k]
    if (type(x) == 'number' and x == x and x < 1e30 and x > -1e30) or type(x) == 'boolean' or (type(x) == 'string' and x ~= '' and #x <= 200) then
      out = out or {}
      out[k] = x
    elseif k == 'couplerStrength' and type(x) == 'number' and x >= 1e30 then
      out = out or {}
      out[k] = 'FLT_MAX'
    elseif type(x) == 'table' then
      local list = namesIn(x)
      if list then
        out = out or {}
        out[k] = list
      end
    end
  end
  return out or false
end

-- Where a mesh's row puts it. A mesh drawn twice has its own name each time ("hub", "hubD").
local function xyzOf(t, none)
  if type(t) ~= 'table' and type(t) ~= 'userdata' and type(t) ~= 'cdata' then return false end
  local x, y, z = tonumber(t.x) or none, tonumber(t.y) or none, tonumber(t.z) or none
  if x == none and y == none and z == none then return false end
  return {x, y, z}
end

-- What a mesh does when what holds it bends or breaks: glass cracks, a lamp goes dark.
local FLEX_EXTRAS = {'deformGroup', 'deformMaterialBase', 'deformMaterialDamaged', 'deformSound', 'deformVolume', 'breakGroup'}

local function beamExtras(b, names)
  local out = nil
  for k, x in pairs(b) do
    if type(k) == 'string' and not BEAM_SAID[k] and ((type(x) == 'number' and x == x and math.abs(x) < 1e30) or type(x) == 'boolean' or (type(x) == 'string' and x ~= '' and #x <= 200)) then
      out = out or {}
      out[k] = x
    end
  end
  for _, k in ipairs({'breakGroup', 'deformGroup', 'name'}) do
    local list = namesIn(b[k])
    if list then
      out = out or {}
      out[k] = list
    end
  end
  -- An L-beam's corner: the point it holds the angle at.
  if b.beamType == 4 and names[b.id3] then
    out = out or {}
    out.id3 = names[b.id3]
  end
  -- Said even when it's the plain kind: the export writes some groups' beams under a heading of another.
  if type(b.breakGroup) == 'string' and b.breakGroup ~= '' then
    out = out or {}
    out.breakGroupType = out.breakGroupType or 0
  end
  return out or false
end

-- A force, or 'FLT_MAX' for one that never breaks or bends: infinity doesn't survive the trip as a
-- number, and the copy's unbreakable beams broke at 65 kN.
local function forceOf(x)
  if type(x) ~= 'number' then return false end
  return x > 1e30 and 'FLT_MAX' or x
end

local function currentVehicle()
  local veh = getPlayerVehicle(0)
  if not veh then return nil end
  local bundle = core_vehicle_manager.getPlayerVehicleData()
  local vdata = bundle and bundle.vdata
  local config = bundle and bundle.config or {}
  local dir = vdata and vdata.vehicleDirectory or ('/vehicles/' .. veh:getJBeamFilename() .. '/')
  local out = {
    id = veh:getID(),
    model = veh:getJBeamFilename(),
    dir = dir,
    main = type(config.partsTree) == 'table' and config.partsTree.chosenPartName or config.mainPartName or '',
    -- One of the game's own cars, or a mod's (the player's own, or somebody else's).
    official = isOfficialContentVPath and isOfficialContentVPath(dir .. 'info.json') or false,
    config = {
      file = config.partConfigFilename,
      parts = config.parts,
      vars = config.vars,
      paints = config.paints,
    },
    jbeamFiles = FS:findFiles(dir, '*.jbeam', -1, true, false),
    models = FS:findFiles(dir, '*.dae', -1, true, false),
    nodes = {},
    beams = {},
    tris = {},
    latches = {},
    torsionbars = {},
    rails = {},
    triggers = {},
    paths = {}, -- which slot each part sits in: "/<slot>/<slot>/<part>"
    tree = {}, -- every slot of the car and what is in it, empty ones too
    flexbodies = {},
  }
  -- The colours it wears, and those its maker offers.
  pcall(function()
    local m = veh:getMetallicPaintData()
    out.worn = {createVehiclePaint(veh.color, m[1]), createVehiclePaint(veh.colorPalette0, m[2]), createVehiclePaint(veh.colorPalette1, m[3])}
    local known = core_vehicles.getModel(out.model)
    out.paints = known and known.model and known.model.paints or nil
  end)
  local function slots(node, parent, path)
    for slot, child in pairs(type(node.children) == 'table' and node.children or {}) do
      if type(child) == 'table' then
        local part = type(child.chosenPartName) == 'string' and child.chosenPartName or ''
        local here = path .. slot .. '/'
        out.tree[#out.tree + 1] = {slot = slot, part = part, parent = parent, path = here}
        slots(child, part, here)
      end
    end
  end
  if type(config.partsTree) == 'table' then slots(config.partsTree, config.partsTree.chosenPartName or config.mainPartName or '', '/') end
  -- The structure as the game built it from the configuration: every value resolved.
  if vdata and vdata.nodes then
    local names = {}
    -- The point and beams the game makes for an inside camera: the copy's own camera makes them again.
    local cameras = {}
    for _, cam in pairs(type(vdata.cameras) == 'table' and type(vdata.cameras.onboard) == 'table' and vdata.cameras.onboard or {}) do
      if type(cam) == 'table' and type(cam.x) == 'number' and cam.camNodeID then cameras[cam.camNodeID] = true end
    end
    local dragScale = type(vdata.options) == 'table' and tonumber(vdata.options.scaledragCoef) or nil
    if dragScale and dragScale <= 0 then dragScale = nil end
    -- The game numbers its groups; what's in the same first one never touches itself.
    local groupNames = {}
    for name, i in pairs(type(vdata.groups) == 'table' and vdata.groups or {}) do groupNames[i] = name end
    for cid = 0, tableSizeC(vdata.nodes) - 1 do
      local n = vdata.nodes[cid]
      if n and not cameras[cid] then
        names[cid] = n.name or tostring(cid)
        out.nodes[#out.nodes + 1] = {id = names[cid], pos = vec(n.pos), weight = n.nodeWeight, part = n.partOrigin, collision = n.collision, selfCollision = n.selfCollision == true,
          -- No mesh hangs on it: a hinge or latch point. Left in the part's group, the copy's skin tore into spikes there.
          loose = n.firstGroup == nil, group = n.firstGroup and groupNames[n.firstGroup] or false, more = extrasOf(n, NODE_EXTRAS),
          -- A crate's points are plain numbers, like the ones the game makes for tyres: these have a name of their own.
          named = n.name ~= nil or nil}
      end
    end
    if vdata.beams then
      for cid = 0, tableSizeC(vdata.beams) - 1 do
        local b = vdata.beams[cid]
        if b and names[b.id1] and names[b.id2] then
          -- Every place filled: a row with a gap goes over as an object with numbered keys, not a list.
          out.beams[#out.beams + 1] = {
            names[b.id1], names[b.id2], b.beamSpring or false, b.beamDamp or false, forceOf(b.beamStrength), forceOf(b.beamDeform), b.partOrigin or false, b.beamType or 0,
            b.beamPrecompression or false, b.beamLongBound or false, b.beamShortBound or false, b.beamLimitSpring or false, b.beamLimitDamp or false,
            type(b.breakGroup) == 'string' and b.breakGroup or false, beamExtras(b, names),
          }
        end
      end
    end
    for _, section in ipairs({'nodes', 'flexbodies'}) do
      for _, row in pairs(type(vdata[section]) == 'table' and vdata[section] or {}) do
        if type(row) == 'table' and type(row.partOrigin) == 'string' and type(row.partPath) == 'string' then out.paths[row.partOrigin] = row.partPath end
      end
    end
    if vdata.triangles then
      for tid = 0, tableSizeC(vdata.triangles) - 1 do
        local t = vdata.triangles[tid]
        if t and names[t.id1] and names[t.id2] and names[t.id3] then
          local more = extrasOf(t, TRI_EXTRAS)
          -- Already times the car's own drag scale: that comes over on its own.
          if dragScale and type(more) == 'table' and type(more.dragCoef) == 'number' then more.dragCoef = more.dragCoef / dragScale end
          out.tris[#out.tris + 1] = {names[t.id1], names[t.id2], names[t.id3], t.partOrigin or false, more}
        end
      end
    end
    -- A tailgate's hinge points are held stiff by these: without them its top edge sank past the hinge.
    for _, t in pairs(type(vdata.torsionbars) == 'table' and vdata.torsionbars or {}) do
      if type(t) == 'table' and names[t.id1] and names[t.id2] and names[t.id3] and names[t.id4] then
        out.torsionbars[#out.torsionbars + 1] = {ids = {names[t.id1], names[t.id2], names[t.id3], names[t.id4]}, part = t.partOrigin or false, spring = t.spring or 0, damp = t.damp or 0,
          deform = forceOf(t.deform), strength = forceOf(t.strength), angle = type(t.precompressionAngle) == 'number' and t.precompressionAngle or false,
          more = extrasOf(t, {'spring2', 'damp2', 'precompressionTime', 'breakGroup', 'breakGroupType'})}
      end
    end
    -- And its hinge edge slides on a rail, as a dashboard does on its mounts.
    for name, r in pairs(type(vdata.rails) == 'table' and vdata.rails or {}) do
      local links = type(r) == 'table' and r['links:']
      if type(name) == 'string' and type(links) == 'table' then
        local rail = {name = name, links = {}, slides = {}, looped = r.looped == true or r.looped == 1, capped = r.capped == true or r.capped == 1}
        for _, cid in ipairs(links) do rail.links[#rail.links + 1] = names[cid] end
        for _, s in pairs(type(vdata.slidenodes) == 'table' and vdata.slidenodes or {}) do
          if type(s) == 'table' and s.railName == name and names[s.id] and s.attached ~= false and s.attached ~= 0 then
            rail.part = rail.part or s.partOrigin
            rail.slides[#rail.slides + 1] = {id = names[s.id], part = s.partOrigin, spring = type(s.spring) == 'number' and s.spring or false, strength = forceOf(s.strength), tolerance = tonumber(s.tolerance) or 0, fixed = not (s.fixToRail == false or s.fixToRail == 0)}
          end
        end
        if #rail.links == #links and #rail.slides > 0 then out.rails[#out.rails + 1] = rail end
      end
    end
    -- What can be clicked (handles, the hood's lever, switches): where each box is and what it runs.
    local runs, others = {}, {}
    for _, l in pairs(type(vdata.triggerEventLinks2) == 'table' and vdata.triggerEventLinks2 or {}) do
      if type(l) == 'table' and type(l.inputAction) == 'string' and l.triggerId then
        -- The game takes "common:" off as it loads: without it a click on the copy finds nothing to run.
        local action = (l.namespace == 'common' and 'common:' or '') .. l.inputAction
        if l.triggerInput == 'action0' then
          runs[l.triggerId] = action
        elseif type(l.triggerInput) == 'string' and l.triggerInput:match('^action[1-9]$') then
          others[l.triggerId] = others[l.triggerId] or {}
          others[l.triggerId][l.triggerInput] = action
        end
      end
    end
    for _, t in pairs(type(vdata.triggers) == 'table' and vdata.triggers or {}) do
      local ref, nx, ny = type(t) == 'table' and vdata.nodes[t.idRef], type(t) == 'table' and vdata.nodes[t.idX], type(t) == 'table' and vdata.nodes[t.idY]
      local action = type(t) == 'table' and runs[t.cid]
      if ref and nx and ny and action and not action:find('enterSeat', 1, true) and t.baseTranslation and t.size then
        local o = vec3(ref.pos)
        local ex = (vec3(nx.pos) - o):normalized()
        local ey = vec3(ny.pos) - o
        ey = (ey - ex * ex:dot(ey)):normalized()
        local ez = ex:cross(ey)
        -- A ball has one size, a box three.
        local b, s = t.baseTranslation, type(t.size) == 'number' and {x = t.size, y = t.size, z = t.size} or t.size
        local p = o + ex * (b.x or 0) + ey * (b.y or 0) + ez * (b.z or 0)
        local function across(k) return math.abs(ex[k] * (s.x or 0)) + math.abs(ey[k] * (s.y or 0)) + math.abs(ez[k] * (s.z or 0)) end
        out.triggers[#out.triggers + 1] = {name = t.name or 'trigger', part = t.partOrigin or false, action = action, also = others[t.cid] or false, pos = {p.x, p.y, p.z}, size = {across('x'), across('y'), across('z')}}
      end
    end
    -- What opens: each latch and the two nodes it holds together.
    for _, c in pairs(type(vdata.controller) == 'table' and vdata.controller or {}) do
      local settings = type(c) == 'table' and c.fileName == 'advancedCouplerControl' and c.name and vdata[c.name]
      local rows = type(settings) == 'table' and settings.couplerNodes
      if type(rows) == 'table' and type(rows[1]) == 'table' and type(rows[2]) == 'table' then
        local at = {}
        for i, h in ipairs(rows[1]) do at[h] = i end
        local a, b = rows[2][at.cid1 or 1], rows[2][at.cid2 or 2]
        if type(a) == 'number' then a = names[a] end
        if type(b) == 'number' then b = names[b] end
        if type(a) == 'string' and type(b) == 'string' then
          out.latches[#out.latches + 1] = {name = c.name, part = c.partOrigin or '', id1 = a, id2 = b, strength = tonumber(rows[2][at.autoCouplingStrength or 3]) or false,
            push = {tonumber(settings.openForceMagnitude) or 0, tonumber(settings.openForceDuration) or 0, tonumber(settings.closeForceMagnitude) or 0, tonumber(settings.closeForceDuration) or 0}}
        end
      end
    end
    if vdata.flexbodies then
      for _, fb in pairs(vdata.flexbodies) do
        if type(fb) == 'table' and fb.mesh then
          -- The nodes it's bound to (its groups are gone by now, these are what they made).
          local bound = {}
          for _, cid in ipairs(type(fb._group_nodes) == 'table' and fb._group_nodes or {}) do
            if names[cid] then bound[#bound + 1] = names[cid] end
          end
          out.flexbodies[#out.flexbodies + 1] = {mesh = fb.mesh, of = fb.originalMesh or false, pos = xyzOf(fb.pos, 0), rot = xyzOf(fb.rot, 0), scale = xyzOf(fb.scale, 1), nodes = bound, part = fb.partOrigin, more = extrasOf(fb, FLEX_EXTRAS)}
        end
      end
    end
    if vdata.refNodes and vdata.refNodes[0] then
      local r = vdata.refNodes[0]
      out.dragScale = dragScale
      out.refNodes = {ref = names[r.ref], back = names[r.back], left = names[r.left], up = names[r.up], leftCorner = names[r.leftCorner], rightCorner = names[r.rightCorner]}
    end
  end
  return out
end

-- ---------------------------------------------------------------- channels

local channels = {}

channels['store:read'] = function(req)
  local path = cleanPath(STORE .. tostring(req.key), true)
  return path and readFile(path) or nil
end

channels['store:write'] = function(req)
  local path = cleanPath(STORE .. tostring(req.key), true)
  if not path then error('Not a place JBeam Forge may write: ' .. tostring(req.key)) end
  writeBinary(path, req.text or '')
  return nil
end

channels['fs:read'] = function(req)
  local path = cleanPath(req.path, false)
  if not path or not FS:fileExists(path) then error('No such file: ' .. tostring(req.path)) end
  local data = readBinary(path) or readFile(path)
  if req.binary then return b64encode(data or '') end
  return data
end

-- Which of these meshes a model file has, without sending it over (the game's shared models are 700 MB).
channels['fs:naming'] = function(req)
  local path = cleanPath(req.path, false)
  local text = path and FS:fileExists(path) and readFile(path) or ''
  local out = {}
  for _, name in ipairs(req.names or {}) do
    if type(name) == 'string' and (text:find('name="' .. name .. '"', 1, true) or text:find('name="' .. name .. ' "', 1, true)) then out[#out + 1] = name end
  end
  return out
end

-- Many small text files in one go (a pack's material.json files): false for one that can't be read.
channels['fs:readMany'] = function(req)
  local out = {}
  for i, p in ipairs(req.paths or {}) do
    local path = cleanPath(p, false)
    out[i] = path and FS:fileExists(path) and readFile(path) or false
  end
  return out
end

-- The materials files that define any of these materials or a paint design of one, for a mod to carry
-- them. Those in vehicles/common are left out: the game loads that folder with every car. The game's
-- own files come before those of cars made here, which are copies. The list is made once a session.
local materialFiles = nil
channels['materials:find'] = function(req)
  if not materialFiles then
    materialFiles = {}
    for _, path in ipairs(FS:findFiles('/vehicles/', '*materials.json', -1, true, false) or {}) do
      local car = path:match('^/vehicles/([^/]+)/')
      if car and car ~= 'common' then
        local ok, found = pcall(jsonReadFile, path)
        local names = {}
        for key, def in pairs(ok and type(found) == 'table' and found or {}) do
          if type(def) == 'table' then names[tostring(def.mapTo or key):lower():gsub('%.skin[_%w]*%..*$', '')] = true end
        end
        local ours = FS:fileExists('/mods/unpacked/jbeam_forge_' .. car .. '/jbforge-export.json') or FS:fileExists('/mods/unpacked/' .. car .. '/jbforge-export.json')
        table.insert(materialFiles, {path = path, names = names, ours = ours and 1 or 0})
      end
    end
    table.sort(materialFiles, function(a, b) return a.ours < b.ours or (a.ours == b.ours and a.path < b.path) end)
  end
  local out = {}
  for _, f in ipairs(materialFiles) do
    for _, name in ipairs(req.names or {}) do
      if f.names[tostring(name):lower()] then out[#out + 1] = f.path break end
    end
  end
  return out
end

-- Take an item out of the library (settings/jbeamForge/library/<kind>/…, put there by the desktop app).
channels['library:remove'] = function(req)
  local gone = 0
  for _, p in ipairs(req.paths or {}) do
    local path = cleanPath(p, true)
    if not path or not path:find('^/settings/jbeamForge/library/%a+/.') then error('Not in the library: ' .. tostring(p)) end
    local files = FS:fileExists(path) and {path} or FS:findFiles(path .. '/', '*', -1, true, false) or {}
    for _, f in ipairs(files) do if FS:removeFile(f) ~= false then gone = gone + 1 end end
    if not FS:fileExists(path) then FS:directoryRemove(path) end
  end
  return gone
end

channels['os:clipboard'] = function(req)
  setClipboard(tostring(req.text or ''))
  return nil
end

-- A file or folder of the game's user folder, in the system's file manager.
channels['os:reveal'] = function(req)
  local path = cleanPath(req.path, false)
  if not path then error('No such file: ' .. tostring(req.path)) end
  Engine.Platform.exploreFolder(path)
  return nil
end

-- What the game has logged so far this session (it is written out in lumps: the last lines may be missing).
channels['log:read'] = function()
  return readFile('/beamng.log') or ''
end

channels['fs:exists'] = function(req)
  local out = {}
  for i, p in ipairs(req.paths or {}) do
    local path = cleanPath(p, false)
    out[i] = path ~= nil and FS:fileExists(path) or false
  end
  return out
end

channels['fs:list'] = function(req)
  local dir = cleanPath(req.dir, false)
  if not dir then return {} end
  return FS:findFiles(dir, req.pattern or '*', req.depth or 0, true, false)
end

channels['fs:writeMany'] = function(req)
  local bytes = 0
  for _, f in ipairs(req.files or {}) do
    local path = cleanPath(f.path, true)
    if not path then error('Not a place JBeam Forge may write: ' .. tostring(f.path)) end
    local data = f.base64 and b64decode(f.base64) or (f.text or '')
    if not writeBinary(path, data) then error('Could not write ' .. path) end
    bytes = bytes + #data
  end
  for _, c in ipairs(req.copies or {}) do
    local from = cleanPath(c.from, false)
    local to = cleanPath(c.to, true)
    if from and to and FS:fileExists(from) then
      local data = readBinary(from) or ''
      writeBinary(to, data)
      bytes = bytes + #data
    end
  end
  return bytes
end

-- A folder holding one mod and nothing else: an installed one, or one being put together to zip.
local function modFolder(path)
  path = cleanPath(path, true)
  if not path then return nil end
  return (path:match('^/mods/unpacked/jbeam_forge_[%w_%-]+/$') or path:match('^/jbeam_forge_exports/[%w_%-]+/$')) and path or nil
end

-- Takes out of a mod folder what this export didn't write: a part renamed or removed since the last
-- install would otherwise stay in the car. Returns how many files went.
channels['fs:prune'] = function(req)
  local root = modFolder(req.root)
  if not root then error('Not a mod JBeam Forge made: ' .. tostring(req.root)) end
  local keep = {}
  for _, p in ipairs(req.keep or {}) do keep[(root .. p):lower()] = true end
  local gone = 0
  for _, p in ipairs(FS:findFiles(root, '*', -1, true, false) or {}) do
    local path = p:sub(1, 1) == '/' and p or ('/' .. p)
    if not keep[path:lower()] and FS:removeFile(path) ~= false then gone = gone + 1 end
  end
  return gone
end

-- A mod folder as a .zip beside it, the one to share or drop in mods/. The folder goes afterwards.
channels['fs:zip'] = function(req)
  local root = modFolder(req.root)
  local to = type(req.to) == 'string' and req.to:match('^/jbeam_forge_exports/[%w_%-]+%.zip$')
  if not root or not to or not root:find('^/jbeam_forge_exports/') then error('Not a place JBeam Forge may write: ' .. tostring(req.to)) end
  if FS:fileExists(to) then FS:removeFile(to) end
  local zip = ZipArchive()
  if not zip:openArchiveName(to, 'w') then error('Could not write ' .. to) end
  for _, p in ipairs(req.files or {}) do
    if FS:fileExists(root .. p) then zip:addFile(root .. p, p) end
  end
  zip:close()
  channels['fs:prune']({root = root, keep = {}})
  FS:directoryRemove(root)
  local stat = FS:stat(to)
  if not stat or not stat.filesize or stat.filesize == 0 then error('Could not write ' .. to) end
  return stat.filesize
end

-- Other mods with the same vehicle folder: the game mixes them all into one car.
channels['mods:clashes'] = function(req)
  local slug = tostring(req.slug or ''):match('^[%w_%-]+$')
  if not slug then return {} end
  local out = {}
  for _, dir in ipairs(FS:directoryList('/mods/unpacked/', false, true) or {}) do
    local name = dir:match('([^/]+)/?$')
    if name and name ~= (type(req.own) == 'string' and req.own or 'jbeam_forge_' .. slug) and FS:directoryExists('/mods/unpacked/' .. name .. '/vehicles/' .. slug .. '/') then out[#out + 1] = name end
  end
  for _, file in ipairs(FS:findFiles('/mods/', '*.zip', 1, true, false) or {}) do
    local zip = ZipArchive()
    if zip:openArchiveName(file, 'r') then
      for _, entry in ipairs(zip:getFileList() or {}) do
        if entry:gsub('^/', ''):find('vehicles/' .. slug .. '/', 1, true) == 1 then
          out[#out + 1] = file:match('([^/]+)$')
          break
        end
      end
    end
    zip:close()
  end
  return out
end

channels['mods:refresh'] = function()
  materialFiles = nil
  -- A mod folder written while the game runs: let the mod manager mount it.
  if core_modmanager and core_modmanager.initDB then core_modmanager.initDB() end
  return nil
end

-- Only which car it is (vehicle:current sends all of it: too much to ask for every second).
channels['vehicle:model'] = function()
  local veh = getPlayerVehicle(0)
  return veh and veh:getJBeamFilename() or nil
end

-- The configurations the game has of the car being driven; of the car it was made from, for a copy
-- JBeam Forge made.
-- The cars there are, for taking parts from one without driving it (no props, and no copies of our own).
channels['cars:list'] = function()
  local out, named = {}, {}
  for key in pairs(core_vehicles.getModelsData()) do
    local model = (core_vehicles.getModel(key) or {}).model or {}
    local dir = '/vehicles/' .. key .. '/'
    local kind = model.Type or ''
    if key ~= 'common' and kind ~= 'Prop' and kind ~= 'Traffic' and kind ~= 'Debug' and not model.isAuxiliary and model.Brand ~= 'JBeam Forge' and FS:directoryExists(dir) then
      local name = (model.Brand and model.Brand ~= '' and (model.Brand .. ' ') or '') .. (model.Name or key)
      named[name] = (named[name] or 0) + 1
      table.insert(out, {model = key, dir = dir, name = name, brand = model.Brand or '', type = kind})
    end
  end
  -- Two of one name (the old and the new Pessima) are told apart by their folders.
  for _, car in ipairs(out) do
    if named[car.name] > 1 then car.name = car.name .. ' (' .. car.model .. ')' end
  end
  table.sort(out, function(a, b) return a.name:lower() < b.name:lower() end)
  return out
end

channels['vehicle:configs'] = function()
  local veh = getPlayerVehicle(0)
  local key = veh and veh:getJBeamFilename()
  if not key then return nil end
  local base = key:match('^(.*)_edit$')
  local known = base and core_vehicles.getModelsData()[base] ~= nil
  local model = core_vehicles.getModel(known and base or key)
  if not model or not model.configs then return nil end
  local configs = {}
  for file, c in pairs(model.configs) do table.insert(configs, {file = file, name = c.Configuration or c.Name or file}) end
  table.sort(configs, function(a, b) return tostring(a.name) < tostring(b.name) end)
  local said = core_vehicle_manager.getPlayerVehicleData()
  local pc = tostring(veh.partConfig or ''):match('([^/]+)%.pc$')
  local m = model.model or {}
  return {
    model = known and base or key,
    name = (m.Brand and (m.Brand .. ' ') or '') .. (m.Name or key),
    current = not known and pc or false,
    ready = said ~= nil and said.vdata ~= nil,
    configs = configs,
  }
end

channels['vehicle:current'] = function()
  return currentVehicle()
end

-- What the driven car's tuning variables and the formulas on them come to ("$fuel", "$=$a*2"), as the
-- game works them out; false for one it has no value for. Each scope is a slot of the car: the values that
-- slot gives its part ("$rotX" of one bulb), on top of those of the slot it sits in.
channels['vehicle:values'] = function(req)
  local bundle = core_vehicle_manager.getPlayerVehicleData()
  local vars = {}
  for k, v in pairs(bundle and bundle.vdata and type(bundle.vdata.variables) == 'table' and bundle.vdata.variables or {}) do
    if type(v) == 'table' then vars[v.name or k] = v end
  end
  vars['$components'] = {val = bundle and bundle.vdata and bundle.vdata.components or {}}
  local parser = require('jbeam/expressionParser')
  local function valueOf(x, with)
    local value = x
    if type(x) == 'string' and x:sub(1, 2) == '$=' then
      value = parser.parseSafe(x, with)
    elseif type(x) == 'string' and x:sub(1, 1) == '$' then
      local had = with[x]
      value = type(had) == 'table' and had.val or had
    end
    return value
  end
  local scopes, out = {}, {}
  for i, scope in ipairs(req.scopes or {}) do
    local outer = scopes[scope.parent or 0] or vars
    local mine = setmetatable({}, {__index = outer})
    for name, x in pairs(type(scope.vars) == 'table' and scope.vars or {}) do mine[name] = {val = valueOf(x, outer)} end
    scopes[i] = mine
    out[i] = {}
    for k, expr in ipairs(type(scope.exprs) == 'table' and scope.exprs or {}) do
      local value = valueOf(expr, mine)
      local t = type(value)
      -- A place or a turn kept with the car's components: where the Burnside's rear seats are.
      if t == 'table' and (type(value.x) == 'number' or type(value.y) == 'number' or type(value.z) == 'number') then
        value, t = {x = tonumber(value.x) or 0, y = tonumber(value.y) or 0, z = tonumber(value.z) or 0}, 'boolean'
      end
      -- False stands for a value too: "none" is what there is no value for.
      out[i][k] = (t == 'number' and value == value and math.abs(value) < 1e30 or t == 'string' or t == 'boolean') and {value} or {}
    end
  end
  return out
end

-- A car to spawn once the game has it: a mod just written is mounted a moment later.
local pendingSpawn = nil

-- Swapping the car (or the game reading a new mod) takes our screen down. When the car was changed
-- from the panel and the panel should stay, it comes back as soon as the game has let go of it.
local comeBack = nil
local asked = nil -- seconds since we last asked for the screen, and how often we did

local function stayOpen(dt)
  if not comeBack then asked = nil return end
  if pendingSpawn then return end
  comeBack = comeBack - (dt or 0)
  if comeBack <= 0 then comeBack = nil return end
  if asked then asked.t = asked.t + (dt or 0) end
  if M.isShowing() then return end
  -- Asked, not yet there: the game's UI is still busy with the new car. Asking on every frame would
  -- queue a screen change for each and hold it up for many seconds.
  if asked and (asked.n >= 3 or asked.t < 1.5) then return end
  -- Another map is loading: the game's screens are all gone for a moment, ours with them.
  local rm = extensions.ui_router_routeManager
  if rm and rm.getRoute and not rm.getRoute(ROUTE) then return end
  asked = {t = 0, n = (asked and asked.n or 0) + 1}
  M.open()
end

local function modelAvailable(model)
  return core_vehicles.getModelsData()[model] ~= nil
end

local function trySpawn(dt)
  if not pendingSpawn then return end
  pendingSpawn.t = pendingSpawn.t + (dt or 0)
  if modelAvailable(pendingSpawn.model) then
    core_vehicles.replaceVehicle(pendingSpawn.model, pendingSpawn.opt)
    pendingSpawn = nil
  elseif pendingSpawn.t > 20 then
    log('E', logTag, 'the game never found ' .. pendingSpawn.model .. ' to spawn')
    pendingSpawn = nil
  end
end

channels['vehicle:spawn'] = function(req)
  if type(req.model) ~= 'string' then error('No vehicle to spawn') end
  local opt = {}
  if type(req.config) == 'string' then opt.config = req.config end
  pendingSpawn = {model = req.model, opt = opt, t = 0}
  comeBack, asked = req.stay and 8 or nil, nil
  trySpawn(0)
  return nil
end

-- ---------------------------------------------------------------- telemetry and performance

-- The last reading from the car's side (jbeamForgeProbe), and when it came.
local telemetry = nil

function M.onTelemetry(t)
  telemetry = t
  if type(t) == 'table' then t.at = os.time() end
end

function M.onDriveReport(d)
  local car = getPlayerVehicle(0)
  log('I', logTag, 'self-test: drive ' .. tostring(car and car:getJBeamFilename() or '?') .. ' ' .. jsonEncode(d or {}))
end

-- Pictures of the car under test, into settings/jbeamForge/shots (the test run collects them): the
-- free camera is put where the view asks, by the car's own axes, and the picture is taken a moment
-- later. Each view: how far forward, to the car's left and up the camera stands from the car.
local SELFTEST_VIEWS = {
  ['front-left'] = {3.6, 2.5, 1.4},
  ['left'] = {0, 4.8, 0.8},
  ['top'] = {0.01, 0, 6.2},
  ['rear-right'] = {-3.6, -2.5, 1.4},
  ['front'] = {4.6, 0, 0.9},
  ['under-left'] = {1.2, 3.4, 0.12},
  ['bonnet'] = {3.1, 0.7, 1.9},
  -- Close views look at a spot of the car (forward, left and up of its middle) instead of the middle.
  ['nose'] = {3.3, 0.9, 1.0, 1.9, 0, 0.2},
  ['door-right'] = {0.9, -2.4, 0.75, 0.1, -0.7, 0.2},
  ['right'] = {0, -4.8, 0.8},
}
local SELFTEST_SHOTS = {{5.2, 'front-left'}, {5.7, 'nose'}, {6.2, 'bonnet'}, {6.7, 'left'}, {7.2, 'top'}, {7.7, 'rear-right'}, {8.2, 'door-right'}, {8.7, 'front'}, {9.2, 'right'}}

local function selftestView(name)
  pcall(function()
    local car = getPlayerVehicle(0)
    local at = SELFTEST_VIEWS[name]
    if not car or not at then return end
    local fwd = car:getDirectionVector():normalized()
    local up = vec3(0, 0, 1)
    local left = up:cross(fwd):normalized()
    -- The middle of the car: its spawn point is at the ground, about under the middle.
    local mid = car:getSpawnWorldOOBB():getCenter()
    local pos = mid + fwd * at[1] + left * at[2] + up * at[3]
    local target = mid + up * 0.1 + fwd * (at[4] or 0) + left * (at[5] or 0) + up * (at[6] or 0)
    local q = quatFromDir((target - pos):normalized(), name == 'top' and fwd or up)
    if not commands.isFreeCamera() then commands.setFreeCamera() end
    core_camera.setPosRot(0, pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w)
  end)
end

local function selftestViewOff()
  pcall(function() if commands.isFreeCamera() then commands.setGameCamera() end end)
end

local function selftestShot(index, vehicle, tag)
  local done, err = pcall(function()
    local dir = 'settings/jbeamForge/shots/'
    if not FS:directoryExists(dir) then FS:directoryCreate(dir, true) end
    local id = createScreenshot2({filename = string.format('%s%02d_%s_%s', dir, index, tostring(vehicle), tag), writeJPG = true, superSampling = 1, rescaleFactor = 0.6})
    if not id or id == 0 then error('the game took none') end
  end)
  if not done then log('W', logTag, 'self-test: no picture: ' .. tostring(err)) end
end

-- Set once a car of the self-test has had its drive: the next look at it is the one after.
local selftestDrove = false

-- The self-test's look at what came apart on a car (jbeamForgeProbe.diagnose), into the log.
function M.onDiagnose(d)
  local car = getPlayerVehicle(0)
  -- The second look at a car comes after its drive: what broke on the move.
  log('I', logTag, 'self-test: ' .. (selftestDrove and 'after-drive ' or 'diagnose ') .. tostring(car and car:getJBeamFilename() or '?') .. ' ' .. jsonEncode(d or {}))
end

local function askTelemetry()
  local veh = getPlayerVehicle(0)
  if veh then veh:queueLuaCommand("extensions.load('jbeamForgeProbe'); jbeamForgeProbe.telemetry()") end
end

-- The driven car as it is: weight, centre of gravity, wheelbase, wheel loads, speed, revs. The
-- reading is a frame behind (the car's side answers on its next update), so this returns the last
-- one and asks for a new one.
channels['vehicle:telemetry'] = function()
  askTelemetry()
  return telemetry
end

-- The game's own performance tests (what fills in the vehicle selector's figures for its cars):
-- 0-100 km/h, top speed, braking and off-road, on the flat test map. They write the figures into
-- the configuration's info file in the user folder, so the selector shows them straight away.
local measure = nil

local function configKey(file)
  return type(file) == 'string' and file:match('([^/]+)%.pc$') or 'default'
end

function M.measured(reason)
  if not measure then return end
  local info = jsonReadFile('/vehicles/' .. measure.model .. '/info_' .. measure.config .. '.json') or {}
  local result = {model = measure.model, config = measure.config, finished = reason or 'done', info = info, telemetry = telemetry}
  jsonWriteFile(STORE .. 'measured/' .. measure.model .. '_' .. measure.config .. '.json', result, true)
  log('I', logTag, 'measured ' .. measure.model .. '/' .. measure.config .. ': ' .. dumps(info['0-100 km/h']) .. ' s to 100, ' .. dumps(info['Top Speed']) .. ' m/s')
  -- On screen too: the player is watching the car, not JBeam Forge.
  local said = {}
  if info['0-100 km/h'] then said[#said + 1] = string.format('0-100 km/h in %.1f s', info['0-100 km/h']) end
  if info['Top Speed'] then said[#said + 1] = string.format('top speed %d km/h', math.floor(info['Top Speed'] * 3.6 + 0.5)) end
  if info['100-0 km/h'] then said[#said + 1] = string.format('100-0 in %.1f m', info['100-0 km/h']) end
  if ui_message then ui_message('JBeam Forge: ' .. (#said > 0 and table.concat(said, ', ') .. '. Export again to put the figures in the mod.' or ('measuring stopped: ' .. tostring(reason))), 15, 'jbeamForge') end
  guihooks.trigger('JBeamForgeEvent', {event = 'measured', payload = result})
  measure.result = result
  measure.stage = 'done'
  -- The game's tester calls this as its own script does; ours takes its place only while measuring.
  local shim = rawget(_G, 'util_saveDynamicData')
  if shim and shim.jbeamForgeShim then rawset(_G, 'util_saveDynamicData', nil) end
end

local function startMeasuring()
  local veh = getPlayerVehicle(0)
  if not veh then return end
  if not rawget(_G, 'util_saveDynamicData') then
    rawset(_G, 'util_saveDynamicData', {jbeamForgeShim = true, heartbeat = function() if measure then measure.beat = 0 end end, vehicleDone = function() M.measured('done') end})
  end
  veh:setPositionRotation(0, 0, 0.5, 0, 0, 0, 1)
  askTelemetry()
  veh:queueLuaCommand("extensions.load('dynamicVehicleData'); dynamicVehicleData.performTests(" .. serialize(measure.model) .. ', ' .. serialize(measure.config) .. ')')
  measure.stage = 'run'
  measure.t = 0
  measure.beat = 0
end

local function measureUpdate(dt)
  if not measure or measure.stage == 'done' then return end
  measure.t = measure.t + (dt or 0)
  measure.beat = (measure.beat or 0) + (dt or 0)
  if measure.stage == 'level' and getMissionFilename():find('/autotest/') and measure.t > 5 then
    measure.stage = 'spawn'
    measure.t = 0
    core_vehicles.replaceVehicle(measure.model, {config = measure.file})
  elseif measure.stage == 'level' and measure.t > 120 then
    M.measured('the test map never loaded')
  elseif measure.stage == 'spawn' and measure.t > 6 then
    startMeasuring()
  elseif measure.stage == 'run' and (measure.beat > 30 or measure.t > 600) then
    M.measured(measure.beat > 30 and 'the car stopped answering' or 'took too long')
  end
end

channels['vehicle:measure'] = function(req)
  local car = currentVehicle()
  local model = type(req.model) == 'string' and req.model or (car and car.model)
  if not model then error('No car to measure: spawn one first') end
  local file = type(req.config) == 'string' and req.config or (car and car.config.file)
  measure = {model = model, file = file, config = configKey(file), stage = 'level', t = 0}
  if getMissionFilename():find('/autotest/') then
    measure.stage = 'spawn'
    core_vehicles.replaceVehicle(model, {config = file})
  else
    freeroam_freeroam.startFreeroamByName('autotest')
  end
  return {model = model, config = measure.config}
end

channels['vehicle:measureStatus'] = function()
  if not measure then return nil end
  return {stage = measure.stage, seconds = measure.t, result = measure.result}
end

-- Checks the game's tester doesn't make: doors and lids open and shut, hydraulic rams move, a 1 m
-- drop onto the wheels, a skidpad, a 50 km/h pole. One after another on the car being driven (all of
-- them, or the ones asked for); the answers come back from the car's side.
local CHECKS = {'doors', 'rams', 'drop', 'skidpad', 'pole'}
local DROP_HEIGHT = 1
local checks = nil
local checksBegin -- below; the wait before the first check ends in checksUpdate

local function checkCar(command)
  local car = getPlayerVehicle(0)
  if car then car:queueLuaCommand("extensions.load('jbeamForgeProbe'); jbeamForgeProbe." .. command) end
end

local function checksFinish(reason)
  if not checks or checks.stage == 'done' then return end
  if checks.pole then
    local pole = be:getObjectByID(checks.pole)
    if pole then pole:delete() end
    checks.pole = nil
  end
  checks.stage = 'done'
  checks.finished = reason or 'done'
  local car = currentVehicle()
  local result = {model = car and car.model, config = car and configKey(car.config.file), finished = checks.finished, checks = checks.out}
  if result.model then jsonWriteFile(STORE .. 'checks/' .. result.model .. '_' .. tostring(result.config) .. '.json', result, true) end
  log('I', logTag, 'checks ' .. tostring(result.model) .. ': ' .. jsonEncode(checks.out))
  local said = {}
  for _, name in ipairs(CHECKS) do
    local c = checks.out[name]
    if c then said[#said + 1] = name .. (c.error and ' failed to run' or c.pass and ' passed' or ' FAILED') end
  end
  if ui_message then ui_message('JBeam Forge checks: ' .. table.concat(said, ', '), 15, 'jbeamForgeChecks') end
  guihooks.trigger('JBeamForgeEvent', {event = 'checks', payload = result})
  checks.result = result
end

function M.onCheck(name, data)
  if not checks or checks.stage == 'done' then return end
  if checks.stage ~= name then return end -- an answer that came after its check was given up on
  checks.out[name] = data
  checks.stage = 'next'
  checks.t = 0
end

-- Back where the checks began, at rest (the drop, skidpad and pole all leave the car elsewhere).
local function checksHome(car)
  if checks.home and spawn and spawn.safeTeleport then spawn.safeTeleport(car, checks.home.pos, checks.home.rot) end
end

local function checksNext(car)
  local name = table.remove(checks.todo, 1)
  if not name then return checksFinish('done') end
  checks.stage = name
  checks.t = 0
  if name == 'doors' then
    checkCar('doorsCheck()')
  elseif name == 'rams' then
    checkCar('ramsCheck()')
  elseif name == 'drop' then
    checksHome(car)
    checks.stage = 'drop-lift'
  elseif name == 'skidpad' then
    checksHome(car)
    checks.stage = 'skidpad-start'
  elseif name == 'pole' then
    checksHome(car)
    checks.stage = 'pole-spawn'
  end
end

local function checksUpdate(dt)
  if not checks or checks.stage == 'done' then return end
  checks.t = checks.t + (dt or 0)
  if checks.stage == 'wait' then
    if checks.t > checks.wait then checksBegin() end
    return
  end
  local car = getPlayerVehicle(0)
  if not car then return checksFinish('the car is gone') end
  if checks.stage == 'next' then
    if checks.t > 1.5 then checksNext(car) end
  elseif checks.stage == 'drop-lift' and checks.t > 3 then
    local pos = car:getPosition()
    car:setPositionNoPhysicsReset(vec3(pos.x, pos.y, pos.z + DROP_HEIGHT))
    checks.stage = 'drop'
    checks.t = 0
    checkCar('dropCheck(' .. DROP_HEIGHT .. ')')
  elseif checks.stage == 'skidpad-start' and checks.t > 3 then
    checks.stage = 'skidpad'
    checks.t = 0
    checkCar('skidpadCheck()')
  elseif checks.stage == 'pole-spawn' and checks.t > 3 then
    -- A bollard 45 m ahead.
    local pos = car:getPosition()
    local dir = car:getDirectionVector()
    dir.z = 0
    dir:normalize()
    local at = pos + dir * 45
    local done, pole = pcall(function() return core_vehicles.spawnNewVehicle('bollard', {pos = at, rot = quat(0, 0, 0, 1), autoEnterVehicle = false}) end)
    if done and pole then
      checks.pole = pole:getID()
      be:enterVehicle(0, car)
    else
      checks.out.pole = {error = 'no bollard could be set up'}
      checks.stage = 'next'
      return
    end
    checks.stage = 'pole'
    checks.t = 0
    checkCar('poleCheck(50, ' .. tostring(at.x) .. ', ' .. tostring(at.y) .. ')')
  elseif checks.t > 45 then
    -- One that never answers doesn't stop the ones after it.
    checks.out[checks.stage] = {error = 'never answered'}
    checks.stage = 'next'
    checks.t = 0
  end
end

function checksBegin()
  local car = getPlayerVehicle(0)
  if not car then return checksFinish('there is no car to check') end
  checks.home = {pos = car:getPosition(), rot = quat(car:getRotation())}
  checks.stage = 'next'
  checks.t = 10
end

-- `wait`: seconds to let a car that is only now being put on the map arrive and settle.
-- `only`: the checks to run, by name (all of them when not given).
channels['vehicle:checks'] = function(req)
  req = type(req) == 'table' and req or {}
  local todo = {}
  for _, name in ipairs(CHECKS) do
    local asked = type(req.only) ~= 'table' or #req.only == 0
    for _, o in ipairs(not asked and req.only or {}) do asked = asked or o == name end
    if asked then todo[#todo + 1] = name end
  end
  checks = {stage = 'wait', t = 0, out = {}, todo = todo, wait = tonumber(req.wait) or 0}
  if checks.wait <= 0 then
    if not getPlayerVehicle(0) then error('No car to check: spawn one first') end
    checksBegin()
  end
  return {started = true}
end

channels['vehicle:checksStatus'] = function()
  if not checks then return nil end
  return {stage = checks.stage, result = checks.result, checks = checks.out}
end

function M.startChecks()
  return channels['vehicle:checks']()
end

-- Live tuning: what the Testing panel's sliders ask of the car being driven, and the map's gravity.
-- Kept per car; another car starts from its own numbers.
local tune = nil
local stockGravity = nil

function M.onTuned(found)
  if tune then tune.found = found end
end

channels['vehicle:tune'] = function(req)
  req = type(req) == 'table' and req or {}
  local car = getPlayerVehicle(0)
  if not car then error('No car to tune: get in one first') end
  tune = {car = car:getID(), set = {spring = tonumber(req.spring) or 1, damper = tonumber(req.damper) or 1, height = tonumber(req.height) or 0, power = tonumber(req.power) or 1, gravity = tonumber(req.gravity) or 1}}
  local s = tune.set
  checkCar(string.format('tune({spring = %f, damper = %f, height = %f, power = %f})', s.spring, s.damper, s.height, s.power))
  if core_environment and core_environment.setGravity then
    stockGravity = stockGravity or core_environment.getGravity()
    if s.gravity ~= 1 or math.abs(core_environment.getGravity() - stockGravity) > 0.001 then core_environment.setGravity(stockGravity * math.max(0, math.min(4, s.gravity))) end
  end
  return nil
end

channels['vehicle:tuned'] = function()
  local car = getPlayerVehicle(0)
  if not tune or not car or car:getID() ~= tune.car then return nil end
  return {set = tune.set, found = tune.found}
end

channels['world:draw'] = function(req)
  overlay = req
  return nil
end

-- The car as its files have it, put on the car as it stands: the same three nodes in both.
-- Returns what turns a point and a direction of the files into the world's.
local function carFrame(veh)
  local data = core_vehicle_manager.getVehicleData(veh:getID())
  local v = data and data.vdata
  local r = v and v.refNodes and v.refNodes[0]
  if not r or not v.nodes or not v.nodes[r.ref] or not v.nodes[r.back] or not v.nodes[r.left] then return nil end
  local function axes(ref, back, left)
    local x = (back - ref):normalized()
    local z = x:cross(left - ref):normalized()
    return x, z:cross(x), z
  end
  local function drawn(id) return vec3(v.nodes[id].pos) end
  local function real(id) return vec3(veh:getNodeAbsPosition(id)) end
  local at, to = drawn(r.ref), real(r.ref)
  local ax, ay, az = axes(at, drawn(r.back), drawn(r.left))
  local bx, by, bz = axes(to, real(r.back), real(r.left))
  local function turn(p) return bx * p:dot(ax) + by * p:dot(ay) + bz * p:dot(az) end
  return function(p) return to + turn(p - at) end, turn
end

-- The game's picture as JBeam Forge's 3D view: its camera goes where the viewport's would be.
local look = nil
local wasFree, wasFov = nil, nil

local function meshAlpha(veh, want)
  -- All of the car first, then the meshes that should look different.
  veh:setMeshAlpha(want.alpha or 1, '', false)
  for _, name in ipairs(want.hide or {}) do veh:setMeshAlpha(0, name, false) end
  for _, name in ipairs(want.show or {}) do veh:setMeshAlpha(1, name, false) end
end

local shownOn = nil -- the car whose meshes were faded, and how

local function lookOff()
  if not look then return end
  look = nil
  pcall(function()
    local veh = shownOn and getObjectByID(shownOn.car)
    if veh then veh:setMeshAlpha(1, '', false) end
  end)
  shownOn = nil
  pcall(function()
    if wasFov then core_camera.setFOV(0, wasFov) end
    if not wasFree and commands.isFreeCamera() then commands.setGameCamera() end
  end)
  wasFree, wasFov = nil, nil
end

local function lookNow()
  local veh = look and getPlayerVehicle(0)
  if not veh then return end
  local place, turn = carFrame(veh)
  if not place then return end
  if wasFree == nil then
    wasFree = commands.isFreeCamera() and true or false
    wasFov = wasFree and core_camera.getFovDeg() or nil
  end
  if not commands.isFreeCamera() then commands.setFreeCamera() end
  local pos = place(vec3(look.eye[1], look.eye[2], look.eye[3]))
  local q = quatFromDir(turn(vec3(look.forward[1], look.forward[2], look.forward[3])):normalized(), turn(vec3(look.up[1], look.up[2], look.up[3])):normalized())
  core_camera.setPosRot(0, pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w)
  core_camera.setFOV(0, look.fov)
  local key = look.faded
  if key and (not shownOn or shownOn.car ~= veh:getID() or shownOn.key ~= key) then
    meshAlpha(veh, look)
    shownOn = {car = veh:getID(), key = key}
  end
end

channels['world:look'] = function(req)
  if not req.eye then
    lookOff()
    return nil
  end
  look = req
  lookNow()
  return nil
end

-- What the player is in, without its structure: cheap enough to ask often.
channels['world:car'] = function()
  local veh = getPlayerVehicle(0)
  if not veh then return nil end
  return {id = veh:getID(), model = veh:getJBeamFilename(), config = tostring(veh.partConfig or '')}
end

channels['ui:close'] = function()
  M.close()
  return nil
end

-- ---------------------------------------------------------------- open, close, draw

function M.call(channel, json)
  local handler = channels[channel]
  if not handler then return fail('JBeam Forge in the game has no "' .. tostring(channel) .. '" yet') end
  local req = json and json ~= '' and json ~= 'null' and jsonDecode(unescapeUnicode(json)) or {}
  local done, result = pcall(handler, req or {})
  if not done then
    log('E', logTag, tostring(channel) .. ': ' .. tostring(result))
    return fail(result)
  end
  return ok(result)
end

-- Something the player should see, in the log and on screen (F10 failing silently looked like a dead key).
local function tell(level, msg)
  log(level, logTag, msg)
  if ui_message then ui_message('JBeam Forge: ' .. msg, 8, 'jbeamForge') end
end

-- The route actually showing, whatever opened or closed it (Esc, the back button, another screen).
local function showing()
  local current = extensions.ui_router and extensions.ui_router.getCurrent and extensions.ui_router.getCurrent()
  if type(current) ~= 'table' then return false end
  -- The router's entry: {request = {name = …}, resolved = {…}, fromRoute = …}.
  local req = type(current.request) == 'table' and current.request or {}
  return req.name == ROUTE or req.fullRoute == ROUTE or current.name == ROUTE
end

M.isShowing = showing

local pendingCheck = nil -- seconds until we look whether the screen really opened
local retried = false

function M.open()
  if showing() then return end
  local rm = extensions.ui_router_routeManager
  if rm and rm.getRoute and not rm.getRoute(ROUTE) then
    tell('E', "its screen isn't registered in the game's interface. Restart the game after installing or updating it; if that doesn't help, a mod that replaces the interface may be blocking it (try the game without other UI mods).")
    return {success = false, reason = 'route not registered'}
  end
  log('I', logTag, 'opening')
  retried = false
  isOpen = true
  local result = extensions.ui_router.navigate(ROUTE)
  if type(result) == 'table' and result.success == false then
    tell('E', 'the screen could not open: ' .. tostring(result.reason or result.message or dumps(result)))
    isOpen = false
    return result
  end
  pendingCheck = 1.5
  return result
end

function M.close()
  isOpen = false
  overlay = nil
  lookOff()
  pendingCheck = nil
  if showing() then
    log('I', logTag, 'closing')
    extensions.ui_router.navigate('play')
  end
end

-- The screen came down (F10, Esc, or the player went to another screen): no navigating from here,
-- the game's router is already on its way somewhere.
function M.screenGone()
  isOpen = false
  overlay = nil
  lookOff()
  pendingCheck = nil
end

function M.toggle()
  comeBack = nil
  if showing() then M.close() else M.open() end
end

-- Follow the route: leaving the screen by any way closes it for us too.
function M.onAfterRouteChange(context)
  local to = context and context.toRoute
  isOpen = type(to) == 'table' and to.name == ROUTE
end

-- F10 is ours: if the game read its controls before this mod was mounted, ask it to read them again.
local bindCheck = 3
local function checkBinding(dt)
  if not bindCheck then return end
  bindCheck = bindCheck - (dt or 0)
  if bindCheck > 0 then return end
  local b = extensions.core_input_bindings
  local bound = b and b.getControlForAction and b.getControlForAction('jbeamForgeToggle')
  if bound then
    log('I', logTag, 'F10 is bound (' .. tostring(bound) .. ')')
    bindCheck = nil
    return
  end
  if bindCheck > -10 then
    log('W', logTag, 'F10 not bound yet: asking the game to read its controls again')
    if extensions.core_input_actions and extensions.core_input_actions.onFileChanged then extensions.core_input_actions.onFileChanged('/lua/ge/extensions/core/input/actions/jbeamForge.json') end
    if b and b.onFileChanged then b.onFileChanged('/settings/inputmaps/keyboard_jbeamForge.json', 'modified') end
    bindCheck = -10 -- one retry, a few seconds on
    return
  end
  bindCheck = nil
  tell('W', 'F10 is not bound. Bind it in Options → Controls → Gameplay → JBeam Forge, or type extensions.jbeamForge.toggle() in the console (~).')
end

local function checkOpened(dt)
  if not pendingCheck then return end
  pendingCheck = pendingCheck - (dt or 0)
  if pendingCheck > 0 then return end
  pendingCheck = nil
  if not showing() and not retried then
    -- The first open can outlast the router's patience while the screen loads: once more.
    retried = true
    log('W', logTag, 'the screen was slow to open: trying again')
    extensions.ui_router.navigate(ROUTE)
    pendingCheck = 4
    return
  end
  if not showing() then
    isOpen = false
    tell('E', "the screen didn't open. A mod that replaces the game's interface may be in the way: try the game without other UI mods, and check the log for JBeam Forge lines.")
  end
end

function M.isOpen()
  return isOpen
end

-- Tell the screens something happened (a car was spawned or switched).
local function emit(event, payload)
  guihooks.trigger('JBeamForgeEvent', {event = event, payload = payload})
end

function M.onVehicleSwitched()
  if isOpen then emit('vehicle:changed', nil) end
end

function M.onVehicleSpawned()
  if isOpen then emit('vehicle:changed', nil) end
end

local nodeColor = ColorF(0.95, 0.75, 0.2, 1)
local beamColor = ColorF(0.3, 0.6, 1, 0.8)

function M.onPreRender()
  if look then pcall(lookNow) end
  if not isOpen or not overlay or not overlay.nodes then return end
  local veh = getPlayerVehicle(0)
  if not veh then return end
  local place = carFrame(veh)
  if not place then return end
  local world = {}
  for i, p in ipairs(overlay.nodes) do
    world[i] = place(vec3(p[1], p[2], p[3]))
    debugDrawer:drawSphere(world[i], 0.02, nodeColor)
  end
  for _, b in ipairs(overlay.beams or {}) do
    local a, c = world[b[1] + 1], world[b[2] + 1]
    if a and c then debugDrawer:drawLine(a, c, beamColor) end
  end
end

-- Stay loaded across maps and scenarios (the game unloads extensions on a map change otherwise).
function M.onInit()
  setExtensionUnloadMode('jbeamForge', 'manual')
end

-- ---------------------------------------------------------------- self-test
--
-- Only when settings/jbeamForge/selftest.json exists (put there by the developer's test run):
-- start a map, wait for the car, open JBeam Forge as F10 does, and write what happened to
-- settings/jbeamForge/selftest-result.json. Without that file none of this runs.

local selftest = nil
local uiReport = nil

channels['selftest:report'] = function(req)
  uiReport = req
  return nil
end

-- What the screen should do in a self-test (nothing, unless selftest.json lists steps).
channels['selftest:plan'] = function()
  if not selftest then return nil end
  return {steps = selftest.steps}
end

local function startSelftest()
  if not selftest and FS:fileExists(STORE .. 'selftest.json') then
    local plan = jsonReadFile(STORE .. 'selftest.json') or {}
    selftest = {stage = 'menu', t = 0, level = plan.level or 'gridmap_v2', steps = plan.steps or {}, vehicle = plan.vehicle, config = plan.config, vehicles = plan.vehicles, measure = plan.measure, drive = plan.drive, serve = plan.serve, measured = {}}
    log('I', logTag, 'self-test: starting')
  end
end

-- Mod scripts run after the mod manager says it's ready, so check on loading too.
M.onModManagerReady = startSelftest

function M.onClientStartMission()
  comeBack = nil -- the car it was waiting on stayed on the last map
end

function M.onClientPostStartMission()
  if selftest and selftest.stage == 'level' then
    selftest.stage = 'drive'
    selftest.t = 0
  end
end

-- ---------------------------------------------------------------- the desktop app, live
--
-- JBeam Forge on the desktop keeps live/ask.json fresh while it's working on a car with the game
-- open; what it asks is answered in live/said.json. Only these, and only while the file is fresh.

local LIVE = STORE .. 'live/'
local LIVE_STALE = 15
local liveMay = {}
for _, name in ipairs({
  'live:level', 'mods:refresh', 'vehicle:spawn', 'vehicle:model', 'vehicle:telemetry', 'vehicle:checks', 'vehicle:checksStatus',
  'vehicle:tune', 'vehicle:tuned', 'vehicle:measure', 'vehicle:measureStatus', 'world:car',
}) do liveMay[name] = true end

local live = {t = 0, said = 0}

local function levelName()
  local file = getMissionFilename and getMissionFilename() or ''
  return file ~= '' and (file:match('levels/([^/]+)') or file) or nil
end

channels['live:level'] = function(req)
  local want = tostring(req.level or ''):match('^[%w_%-]+$')
  if not want then error('No map to go to') end
  if levelName() == want then return nil end
  if not freeroam_freeroam.startFreeroamByName(want) then error('This game has no map called ' .. want) end
  return nil
end

local function liveUpdate(dt)
  live.t = live.t + (dt or 0)
  if live.t < 0.1 then return end
  live.said = live.said + live.t
  live.t = 0
  if not FS:fileExists(LIVE .. 'ask.json') then return end
  local ask = jsonReadFile(LIVE .. 'ask.json')
  if type(ask) ~= 'table' or not ask.alive or os.time() - ask.alive > LIVE_STALE then return end
  -- A request from before this game started is answered too: the app is still waiting for it.
  if ask.channel and ask.id ~= live.id then
    live.id = ask.id
    live.reply = liveMay[ask.channel] and M.call(ask.channel, ask.req) or fail('The desktop app may not ask for ' .. tostring(ask.channel))
  elseif live.said < 1 then
    return
  end
  live.said = 0
  local veh = getPlayerVehicle(0)
  jsonWriteFile(LIVE .. 'said.json', {at = os.time(), level = levelName(), model = veh and veh:getJBeamFilename() or nil, id = live.id, reply = live.reply}, false, nil, true)
end

function M.onUpdate(dtReal)
  liveUpdate(dtReal)
  trySpawn(dtReal)
  stayOpen(dtReal)
  measureUpdate(dtReal)
  checksUpdate(dtReal)
  checkBinding(dtReal)
  checkOpened(dtReal)
  if not selftest then return end
  selftest.t = selftest.t + (dtReal or 0)
  -- The map's start event can go missing (a car coming apart on spawn): a car in the world will do.
  if selftest.stage == 'level' and selftest.t > 45 and getPlayerVehicle(0) then
    selftest.stage = 'drive'
    selftest.t = 0
  end
  if selftest.stage == 'menu' and selftest.t > 8 then
    selftest.stage = 'level'
    selftest.t = 0
    freeroam_freeroam.startFreeroamByName(selftest.level)
  elseif selftest.stage == 'drive' and selftest.measure and selftest.vehicles then
    -- Each car through the game's performance tests, one after another.
    if not measure or measure.stage == 'done' then
      if measure and measure.result then
        selftest.measured[#selftest.measured + 1] = measure.result
        jsonWriteFile(STORE .. 'selftest-measured.json', selftest.measured, true)
      end
      selftest.vi = (selftest.vi or 0) + 1
      local v = selftest.vehicles[selftest.vi]
      if v then
        log('I', logTag, 'self-test: measuring ' .. tostring(v.vehicle) .. ' ' .. tostring(v.config or ''))
        measure = nil
        local done, err = pcall(channels['vehicle:measure'], {model = v.vehicle, config = v.config})
        if not done then log('E', logTag, 'self-test: could not measure ' .. tostring(v.vehicle) .. ': ' .. tostring(err)) end
      else
        selftest.vehicles = nil
        selftest.measure = nil
        measure = nil
      end
    end
  elseif selftest.stage == 'drive' and selftest.vehicles then
    -- A batch of cars, one after another: each gets a while to load and settle (its log lines are what count).
    -- Pictures once it has settled, from all round, above and low down; one more after the drive.
    local shot = SELFTEST_SHOTS[(selftest.shots or 0) + 1]
    if selftest.vi and shot and selftest.t > shot[1] then
      if selftest.aimed ~= shot[2] then
        selftest.aimed = shot[2]
        selftestView(shot[2])
      elseif selftest.t > shot[1] + 0.35 then
        selftest.shots = (selftest.shots or 0) + 1
        selftestShot(selftest.vi, selftest.vehicles[selftest.vi].vehicle, selftest.shots .. '-' .. shot[2])
        if not SELFTEST_SHOTS[selftest.shots + 1] then selftestViewOff() end
      end
    end
    if selftest.drive and selftest.vi and selftest.drove and not selftest.viewed and selftest.t > 19 then
      selftest.viewed = 1
      selftestView('front-left')
    end
    if selftest.drive and selftest.vi and selftest.viewed == 1 and selftest.t > 19.5 then
      selftest.viewed = 2
      selftestShot(selftest.vi, selftest.vehicles[selftest.vi].vehicle, '10-after-drive')
      selftestViewOff()
      selftestDrove = true
      local car = getPlayerVehicle(0)
      if car then car:queueLuaCommand('jbeamForgeProbe.diagnose()') end
    end
    if selftest.vi and not selftest.diagnosed and selftest.t > 10.6 then
      selftest.diagnosed = true
      local car = getPlayerVehicle(0)
      if car then car:queueLuaCommand("extensions.load('jbeamForgeProbe'); jbeamForgeProbe.diagnose()") end
    end
    -- With "drive": full throttle for a few seconds after the look, then what the car did.
    if selftest.drive and selftest.vi and not selftest.throttled and selftest.t > 11 then
      selftest.throttled = true
      local car = getPlayerVehicle(0)
      if car then car:queueLuaCommand("extensions.load('jbeamForgeProbe'); jbeamForgeProbe.driveStart()") end
    end
    if selftest.drive and selftest.vi and not selftest.drove and selftest.t > 18 then
      selftest.drove = true
      local car = getPlayerVehicle(0)
      if car then car:queueLuaCommand('jbeamForgeProbe.driveReport()') end
    end
    if selftest.checks and selftest.vi and not selftest.checked and selftest.t > 20 then
      selftest.checked = true
      pcall(M.startChecks)
    end
    -- A car being checked has until its checks are done (or a minute and a half).
    local checking = selftest.checks and selftest.vi and selftest.t < 110 and (not selftest.checked or (checks and checks.stage ~= 'done'))
    if not checking and selftest.t > (selftest.vi and (selftest.drive and 21 or 15) or 8) then
      selftest.diagnosed = false
      selftest.throttled = false
      selftest.drove = false
      selftest.viewed = nil
      selftest.shots = nil
      selftest.aimed = nil
      selftestDrove = false
      selftest.checked = nil
      selftest.vi = (selftest.vi or 0) + 1
      local v = selftest.vehicles[selftest.vi]
      selftest.t = 0
      if v then
        log('I', logTag, 'self-test: spawning ' .. tostring(v.vehicle) .. ' ' .. tostring(v.config or ''))
        -- Every car starts from the same clear spot: where the first one stood, not where the last one drove to.
        pcall(function()
          local here = getPlayerVehicle(0)
          if not selftest.home and here then selftest.home = {pos = here:getPosition(), rot = quat(here:getRotation())} end
          if selftest.home and here and spawn and spawn.safeTeleport then spawn.safeTeleport(here, selftest.home.pos, selftest.home.rot) end
        end)
        local done, err = pcall(function() core_vehicles.replaceVehicle(v.vehicle, v.config and {config = v.config} or {}) end)
        if not done then log('E', logTag, 'self-test: could not spawn ' .. tostring(v.vehicle) .. ': ' .. tostring(err)) end
      else
        -- The batch is through (the last car had its full turn too).
        selftest.vehicles = nil
        selftest.vi = nil
        log('I', logTag, 'self-test: batch done')
        if selftest.serve then
          -- One of the game's own cars while waiting, so the batch's files can be swapped for the next.
          pcall(function() core_vehicles.replaceVehicle('pickup', {}) end)
          -- The game writes its log a block at a time: a few long lines after the last car's push them out to the
          -- file (few, because the log stops taking lines at 15000).
          for _ = 1, 16 do log('D', logTag, 'self-test: flush ' .. string.rep('.', 65536)) end
          jsonWriteFile(STORE .. 'queue-done.json', {id = selftest.queueId}, false)
        end
      end
    end
  elseif selftest.stage == 'drive' and selftest.serve then
    -- Kept open for the next batch: a test run drops queue.json here (the mods are already in
    -- place), the game picks up the new files, and the cars go through as above.
    if selftest.t > 1 then
      selftest.t = 0
      if FS:fileExists(STORE .. 'queue.json') then
        local q = jsonReadFile(STORE .. 'queue.json') or {}
        FS:removeFile(STORE .. 'queue.json')
        if core_modmanager and core_modmanager.initDB then core_modmanager.initDB() end
        selftest.vehicles = q.vehicles or {}
        selftest.drive = q.drive
        selftest.checks = q.checks
        selftest.queueId = q.id
        selftest.vi = nil
        log('I', logTag, 'self-test: batch ' .. tostring(q.id) .. ' with ' .. tostring(#selftest.vehicles) .. ' cars')
      elseif FS:fileExists(STORE .. 'quit.json') then
        FS:removeFile(STORE .. 'quit.json')
        selftest = nil
        log('I', logTag, 'self-test: serving stopped')
        return
      end
    end
  elseif selftest.stage == 'drive' and selftest.t > 8 and selftest.vehicle and not selftest.spawned then
    -- The car under test (a mod's vehicle), in place of the map's own.
    selftest.spawned = true
    selftest.t = 0
    log('I', logTag, 'self-test: spawning ' .. tostring(selftest.vehicle) .. ' ' .. tostring(selftest.config or ''))
    core_vehicles.replaceVehicle(selftest.vehicle, selftest.config and {config = selftest.config} or {})
  elseif selftest.stage == 'drive' and selftest.t > 12 and getPlayerVehicle(0) then
    -- Press F10 the way the player does: through the game's controls, not by calling open().
    selftest.stage = 'press'
    selftest.t = 0
    local b = extensions.core_input_bindings
    selftest.bound = b and b.getControlForAction and b.getControlForAction('jbeamForgeToggle') or false
    local rm = extensions.ui_router_routeManager
    selftest.routeRegistered = rm and rm.getRoute and rm.getRoute(ROUTE) ~= nil or false
    local pressed = pcall(function() extensions.core_input_actions.triggerDownUp('jbeamForgeToggle') end)
    selftest.pressed = pressed
  elseif selftest.stage == 'press' and selftest.t > 8 then
    selftest.f10Opened = showing()
    selftest.stage = 'open'
    selftest.t = 0
    if not selftest.f10Opened then
      local navigated = M.open()
      selftest.navigate = navigated and {success = navigated.success, reason = navigated.reason or navigated.message} or 'nothing'
    end
  elseif selftest.stage == 'open' and (selftest.t > 300 or (selftest.t > 25 and (#selftest.steps == 0 or (uiReport and uiReport.done)))) then
    local car = currentVehicle()
    if car then jsonWriteFile(STORE .. 'selftest-car.json', car, false) end
    local current = extensions.ui_router.getCurrent and extensions.ui_router.getCurrent()
    jsonWriteFile(STORE .. 'selftest-result.json', {
      opened = isOpen,
      f10 = {bound = selftest.bound, routeRegistered = selftest.routeRegistered, pressed = selftest.pressed, opened = selftest.f10Opened},
      navigate = selftest.navigate,
      route = type(current) == 'table' and (current.name or current.routeName or dumps(current):sub(1, 400)) or tostring(current),
      ui = uiReport,
      spawned = selftest.vehicle,
      measured = #selftest.measured > 0 and selftest.measured or nil,
      vehicle = car and {model = car.model, nodes = #car.nodes, beams = #car.beams, flexbodies = #car.flexbodies, models = car.models, configFile = car.config.file} or nil,
    }, true)
    log('I', logTag, 'self-test: done')
    selftest = nil
  end
end

function M.onExtensionLoaded()
  log('I', logTag, 'JBeam Forge is ready: press F10 to open it.')
  startSelftest()
end

return M
