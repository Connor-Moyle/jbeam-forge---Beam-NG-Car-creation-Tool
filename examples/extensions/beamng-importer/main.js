/* global forge */
// BeamNG vehicle importer: an example JBeam Forge extension.
//
// "Import a BeamNG vehicle" (Command Palette, Ctrl+K) asks for a vehicle's zip
// (BeamNG.drive/content/vehicles/<car>.zip, or a mod's zip) or its info.json
// in an unpacked folder, then:
//   1. makes a new mod ("<car>_edit", so it never clashes with the original);
//   2. asks you to declare you own the game and the mod will be free;
//   3. imports every .dae model of the vehicle (BeamNG space, 1:1: no scaling);
//   4. asks which of the car's configurations to open (its .pc files), reads the
//      jbeam, picks the parts of that one, and adds their nodes, beams and collision triangles with their values (spring,
//      damping, weight, collision…), tied to the mod's parts by the meshes
//      each jbeam part draws (its flexbodies), and its lamps, moving parts, steering, mirrors and cameras
//      as systems (the Systems workspace);
//   5. keeps every .jbeam, .pc and info file with the project (Reference car
//      panel) so nothing is lost: slidenodes, powertrain, controllers
//      and the like are there to copy from.
// Nodes come in as hand-placed, so Generate keeps them.
//
// "Open another configuration of this car" takes the project's parts and
// structure to another of the car's .pc files, from the files kept with it.
// What both configurations have keeps your changes.

const NODE_ID = /^(?=.*[A-Za-z])[A-Za-z0-9_]+$/;
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
// Columns and settings the app writes itself.
const NODE_SKIP = new Set(['id', 'posX', 'posY', 'posZ', 'nodeWeight', 'group']);
const BEAM_SKIP = new Set(['id1', 'id2']);
const TRI_SKIP = new Set(['id1', 'id2', 'id3', 'group']);
const DEFAULT_NODE_WEIGHT = 25;

forge.commands.register({
  id: 'import-vehicle',
  label: 'Import a BeamNG vehicle',
  run: () =>
    importVehicle().catch((err) => {
      forge.ui.notify(`Import stopped: ${err && err.message ? err.message : String(err)}`, 'danger');
    }),
});

forge.commands.register({
  id: 'open-configuration',
  label: 'Open another configuration of this car',
  run: (config) =>
    openConfiguration(config).catch((err) => {
      forge.ui.notify(`Not opened: ${err && err.message ? err.message : String(err)}`, 'danger');
    }),
});

async function importVehicle() {
  const picked = await forge.files.pickFile('Pick a BeamNG vehicle: its .zip, or info.json in an unpacked vehicle folder', ['zip', 'json', 'jbeam']);
  if (!picked) return;

  // ---- find the vehicle folder (unpacking the zip's vehicles/<car>/ if needed)
  let folder;
  let carId;
  if (/\.zip$/i.test(picked)) {
    const entries = await forge.files.zipList(picked);
    const counts = {};
    for (const e of entries) {
      const m = /^vehicles\/([^/]+)\/[^/]+\.jbeam$/i.exec(e.name) || /^vehicles\/([^/]+)\/.+\.jbeam$/i.exec(e.name);
      if (m && m[1] !== 'common') counts[m[1]] = (counts[m[1]] || 0) + 1;
    }
    carId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    if (!carId) throw new Error('No vehicles/<name>/ folder with jbeam files in that zip.');
    forge.ui.notify(`Unpacking ${carId}…`);
    const root = await forge.files.zipExtract(picked, [`vehicles/${carId}/`]);
    folder = join(join(root, 'vehicles'), carId);
  } else {
    folder = dirname(picked);
    carId = basename(folder);
  }

  // ---- read every file of the vehicle
  const files = await walk(folder, 4);
  const texts = {};
  let textBytes = 0;
  for (const f of files) {
    if (!/\.(jbeam|pc|json)$/i.test(f.name) || f.size > 4 * 1024 * 1024 || textBytes + f.size > 30 * 1024 * 1024) continue;
    texts[f.rel] = await forge.files.readText(f.path);
    textBytes += f.size;
  }
  const info = parseJson(texts['info.json']) || {};
  const parts = await readParts(texts);
  const pcName = await chooseConfig(texts, typeof info.default_pc === 'string' ? info.default_pc : null);
  if (pcName === false) return;
  const { included, parentOf, variables } = partsOn(parts, texts, pcName);

  // ---- the new mod, and the porting declaration
  const niceName = await displayName(info, carId);
  // false when the user kept the open mod (cancelled "Save changes?"): stop, never touch that one.
  const made = await forge.project.create({ name: `${niceName} (edit)`, slug: `${slug(carId)}_edit`, brand: String(info.Brand || ''), description: `${niceName}, changed with JBeam Forge.` });
  if (!made) return;
  await forge.project.declarePort({ game: 'BeamNG.drive', credit: String(info.Author || 'BeamNG') });

  // ---- models
  const models = files.filter((f) => /\.dae$/i.test(f.name));
  if (!models.length) forge.ui.notify('The vehicle has no .dae models in its folder (they may be in vehicles/common).', 'warning');
  const meshes = [];
  // A car of the game's own wears the game's materials by name: its textures are spread over the whole install.
  const stock = /[\\/]content[\\/]vehicles[\\/][^\\/]+\.zip$/i.test(picked);
  for (const m of models) {
    forge.ui.notify(`Importing ${m.name}…`);
    const r = await forge.import.file(m.path, stock ? { gameMaterials: true } : {});
    meshes.push(...r.meshes);
  }

  const brought = await bringStructure({ label: `Bring over ${niceName}'s structure`, parts, included, parentOf, variables, meshes });
  const { nodes, beams, tris, skipped, ignore } = brought;
  await bringColours(niceName, info, parts, included, texts, pcName, stock ? join(dirname(picked), 'common.zip') : null);

  // ---- keep the files and the spec sheet
  const specs = {};
  for (const k of ['Name', 'Brand', 'Author', 'Body Style', 'Country', 'Type', 'Derby Class', 'Region']) if (typeof info[k] === 'string' && info[k]) specs[k] = info[k];
  if (info.Years && Number.isFinite(info.Years.min)) specs.Years = `${info.Years.min}–${info.Years.max}`;
  const pcInfo = parseJson(texts[`info_${pcName}.json`]) || {};
  for (const k of ['Configuration', 'Weight', 'Power', 'Torque', 'Top Speed', '0-100 km/h', 'Drivetrain', 'Transmission', 'Fuel Type']) if (pcInfo[k] !== undefined && typeof pcInfo[k] !== 'object') specs[k] = String(pcInfo[k]);
  specs['Imported parts'] = `${included.length} of ${Object.keys(parts).length} (configuration ${pcName || 'default'})`;
  await forge.project.setReference({ game: 'BeamNG.drive', carId, folder, files: texts, specs, config: pcName });

  const extra = [];
  for (const name of included) for (const section of ['slidenodes', 'rails', 'pressureWheels', 'powertrain', 'controller']) if (parts[name][section]) extra.push(section);
  forge.ui.notify(
    `${niceName}: ${meshes.length - ignore.length} meshes, ${nodes.length} nodes, ${beams.length} beams, ${tris.length} triangles.` +
      (extra.length ? ` Also in its jbeam (see Reference car → Files): ${[...new Set(extra)].join(', ')}.` : '') +
      (skipped.options ? ` ${skipped.options} values that used expressions were left at the part's defaults.` : ''),
    'success',
  );
}

/** Its factory paints, those this configuration wears, and its paint designs and trims (the game's own materials, by name). */
async function bringColours(niceName, info, parts, included, texts, pcName, commonZip) {
  const offered = { ...(info.paints || {}) };
  const libraries = Object.entries(texts).filter(([rel]) => /\.paintLibrary\.json$/i.test(rel)).map(([, text]) => parseJson(text));
  if (commonZip && ((info.paintCollections || []).length || (info.libraryPaints || []).length)) {
    // Most cars only name their paints: the colours are in the game's shared paint library.
    const root = await forge.files.zipExtract(commonZip, ['vehicles/common/paintLibraries/']).catch(() => null);
    for (const f of root ? await walk(root, 5).catch(() => []) : []) if (/\.paintLibrary\.json$/i.test(f.name)) libraries.push(parseJson(await forge.files.readText(f.path)));
  }
  const known = Object.assign({}, ...libraries.map((l) => (l && l.paints) || {}));
  const sets = Object.assign({}, ...libraries.map((l) => (l && l.paintCollections) || {}));
  for (const id of [...(info.libraryPaints || []), ...(info.paintCollections || []).flatMap((c) => (sets[c] && sets[c].paints) || [])]) if (known[id]) offered[known[id].name || id] = known[id];
  const num = (v, max) => (Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
  const list = Object.entries(offered).filter(([, p]) => p && Array.isArray(p.baseColor) && p.baseColor.length >= 3).sort(([a], [b]) => a.localeCompare(b)).map(([name, p], i) => {
    const alpha = num(p.baseColor[3] === undefined ? 1 : p.baseColor[3], 2);
    return { id: `game_${i + 1}`, name, color: p.baseColor.slice(0, 3).map((v) => num(v, 1)), ...(alpha !== 1 ? { alpha } : {}), metallic: num(p.metallic, 1), roughness: num(p.roughness, 1), clearcoat: num(p.clearcoat, 1), clearcoatRoughness: num(p.clearcoatRoughness, 1) };
  });
  const said = parseJson(texts[`info_${pcName}.json`]) || {};
  const worn = said.defaultMultiPaintSetup || {};
  const defaults = [1, 2, 3].map((n) => {
    const name = worn[`paint${n}`] || said[`defaultPaintName${n}`] || info[`defaultPaintName${n}`];
    const hit = list.find((p) => p.name === name);
    return hit ? hit.id : null;
  });

  // Each slot of designs the car has, and which the configuration picks.
  const pc = parseJson(texts[`${pcName}.pc`]) || {};
  const chosen = pc.parts && typeof pc.parts === 'object' ? pc.parts : pc;
  const skins = [];
  for (const row of included.flatMap((n) => slotsOf(parts[n]))) {
    if (!(row.name === 'paint_design' || /skin_/.test(row.name)) || skins.some((s) => s.slot === row.name)) continue;
    const choices = Object.entries(parts).flatMap(([part, body]) => {
      const skin = body.skinName || body.globalSkin;
      if (typeof skin !== 'string' || !skin || ![].concat(body.slotType || []).includes(row.name)) return [];
      const colors = [body.default_color, body.default_color_2, body.default_color_3].filter((c) => typeof c === 'string' && c);
      return [{ part, name: String((body.information || {}).name || part), skin, ...(typeof body.skinType === 'string' && body.skinType ? { skinType: body.skinType } : {}), ...(colors.length ? { colors } : {}) }];
    });
    const fitted = chosen[row.name] === undefined ? row.default || '' : chosen[row.name];
    if (choices.length) skins.push({ slot: row.name, label: String(row.description || row.name).slice(0, 100), fitted: typeof fitted === 'string' ? fitted : '', choices });
  }
  const changes = [];
  if (list.length) changes.push({ op: 'replace', path: '/paints', value: { list, defaults } });
  if (skins.length) changes.push({ op: 'add', path: '/features/gameSkins', value: skins });
  if (changes.length) await forge.project.update(`${niceName}'s colours`, changes);
}

/** Every jbeam part in the car's files, by name. */
async function readParts(texts) {
  const parts = {};
  for (const [rel, text] of Object.entries(texts)) {
    if (!/\.jbeam$/i.test(rel)) continue;
    try {
      const doc = await forge.jbeam.parse(text);
      for (const [name, body] of Object.entries(doc || {})) if (body && typeof body === 'object' && !Array.isArray(body)) parts[name] = body;
    } catch (err) {
      forge.log(`skipped ${rel}: ${err.message}`);
    }
  }
  return parts;
}

/** Which configuration to open: asked when the car has several. Null: it has none; false: cancelled. */
async function chooseConfig(texts, standard) {
  const names = Object.keys(texts).filter((r) => /\.pc$/i.test(r) && !r.includes('/')).map((r) => r.replace(/\.pc$/i, '')).sort((a, b) => a.localeCompare(b));
  if (names.length < 2) return names[0] || null;
  const label = (n) => {
    const said = (parseJson(texts[`info_${n}.json`]) || {}).Configuration;
    const words = typeof said === 'string' && said && !/^vehiclesData\./.test(said) ? said : n.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
    return n === standard ? `${words} (the game’s default)` : words;
  };
  const picked = await forge.ui.choose('Which configuration?', names.map((n) => ({ value: n, label: label(n) })), names.includes(standard) ? standard : names[0]);
  return picked || false;
}

/** The parts a configuration puts on the car, what each sits on, and the tuning values. */
function partsOn(parts, texts, pcName) {
  const pc = (pcName && parseJson(texts[`${pcName}.pc`])) || {};
  const chosen = pc.parts && typeof pc.parts === 'object' ? pc.parts : pc;
  const main = (typeof pc.mainPartName === 'string' && parts[pc.mainPartName] && pc.mainPartName) || Object.keys(parts).find((n) => parts[n].slotType === 'main');
  if (!main) throw new Error('No main part (slotType "main") in the jbeam files.');
  const included = [];
  const parentOf = {};
  const has = (k) => typeof chosen[k] === 'string';
  const visit = (name, parent, path) => {
    if (!name || !parts[name] || included.includes(name)) return;
    included.push(name);
    parentOf[name] = parent;
    for (const s of slotsOf(parts[name])) {
      const at = `${path}${s.name}/`;
      const pick = has(at) ? chosen[at] : has(s.name) ? chosen[s.name] : s.default;
      visit(pick && pick !== 'none' && !parts[pick] ? s.default : pick, name, at);
    }
  };
  visit(main, null, '/');
  const variables = variableDefaults(included.map((n) => parts[n]));
  for (const [k, v] of Object.entries(pc.vars || {})) if (Number.isFinite(v)) variables[k.replace(/^\$/, '')] = v;
  return { included, parentOf, variables };
}

/** Another of the car's configurations, in the project that's open. */
async function openConfiguration(wanted) {
  const doc = await forge.project.get();
  const ref = doc && doc.reference;
  if (!ref || ref.kind !== 'game' || !/^beamng/i.test(ref.game || '')) throw new Error('this project wasn’t started from a BeamNG car.');
  const parts = await readParts(ref.files);
  const pcName = typeof wanted === 'string' && `${wanted}.pc` in ref.files ? wanted : await chooseConfig(ref.files, ref.config || null);
  if (!pcName) return;
  if (pcName === ref.config) {
    forge.ui.notify('That configuration is the one that’s open.');
    return;
  }
  const { included, parentOf, variables } = partsOn(parts, ref.files, pcName);
  const before = new Set(partsOn(parts, ref.files, ref.config || null).included);
  const meshes = [...new Set([...Object.keys(doc.assignments), ...doc.ignoredMeshes])].filter((k) => !k.includes('/')).map((key) => ({ key, name: key.slice(key.indexOf(':') + 1) }));
  const { nodes, beams } = await bringStructure({ label: `Open the ${pcName} configuration`, parts, included, parentOf, variables, meshes, before, reference: { ...ref, config: pcName } });
  forge.ui.notify(`Now the ${pcName.replace(/_/g, ' ')} configuration: ${nodes.length} nodes, ${beams.length} beams. Undo takes it back.`, 'success');
}

/**
 * The parts' meshes sorted into the mod's parts, and their nodes, beams and triangles on them.
 * `before`: the parts of the configuration the project had, when it goes from one to another.
 */
async function bringStructure({ label, parts, included, parentOf, variables, meshes, before, reference }) {
  // Which jbeam part draws which mesh.
  const meshPart = {};
  for (const name of included) for (const row of tableRows(parts[name].flexbodies)) if (typeof row.mesh === 'string' && !(row.mesh in meshPart)) meshPart[row.mesh] = name;
  // What it moves (steering wheel, needles, pedals) is drawn by its props.
  for (const name of included) for (const row of tableRows(parts[name].props)) if (typeof row.mesh === 'string' && !/^(SPOT|POINT)LIGHT$/.test(row.mesh) && !(row.mesh in meshPart)) meshPart[row.mesh] = name;

  // Meshes this configuration puts on the car that another had set aside are sorted into parts again.
  let doc = await forge.project.get();
  const on = new Set(meshes.filter((m) => baseName(m.name) in meshPart).map((m) => m.key));
  if (doc.ignoredMeshes.some((k) => on.has(k))) await forge.project.update('Show this configuration', [{ op: 'replace', path: '/ignoredMeshes', value: doc.ignoredMeshes.filter((k) => !on.has(k)) }]);
  await forge.parts.autoClassify();
  doc = await forge.project.get();
  // Meshes no included part draws (other configurations' parts, LODs) are set aside.
  const ignore = meshes.filter((m) => !(baseName(m.name) in meshPart)).map((m) => m.key);

  // A body part to fall back on.
  let body = doc.parts.find((p) => p.taxonomyId === 'body') || doc.parts.find((p) => !p.parentPartId);
  if (!body) {
    const bodyPart = await forge.parts.create('body', meshes.filter((m) => !ignore.includes(m.key)).map((m) => m.key));
    doc = await forge.project.get();
    body = doc.parts.find((p) => p.id === bodyPart.id);
  }

  // jbeam part → mod part: the part most of its meshes went to, else its parent's, else the body.
  const votes = {};
  for (const m of meshes) {
    const jp = meshPart[baseName(m.name)];
    const pp = doc.assignments[m.key];
    if (!jp || !pp) continue;
    votes[jp] = votes[jp] || {};
    votes[jp][pp] = (votes[jp][pp] || 0) + 1;
  }
  const partFor = {};
  // The shell is the mod's body whatever its trim was sorted as: the part the game tells front and up
  // by, or the one with the most nodes.
  const count = (n) => tableRows(parts[n].nodes).length;
  const shells = included.filter((n) => count(n) && tableRows(parts[n].refNodes).length);
  const shell = (shells.length ? shells : included.filter(count)).sort((a, b) => count(b) - count(a))[0];
  if (shell) partFor[shell] = body.id;
  const resolve = (name) => {
    if (partFor[name]) return partFor[name];
    const v = votes[name];
    const best = v && Object.keys(v).sort((a, b) => v[b] - v[a])[0];
    partFor[name] = best || (parentOf[name] ? resolve(parentOf[name]) : body.id);
    return partFor[name];
  };
  const assignments = { ...doc.assignments };
  for (const m of meshes) if (!assignments[m.key] && !ignore.includes(m.key) && meshPart[baseName(m.name)]) assignments[m.key] = resolve(meshPart[baseName(m.name)]);

  // ---- structure
  const nodes = [];
  const beams = [];
  const tris = [];
  const seen = new Set();
  const skipped = { nodes: 0, beams: 0, tris: 0, options: 0 };
  for (const name of included) {
    const partId = resolve(name);
    for (const row of tableRows(parts[name].nodes, variables)) {
      const id = row.id;
      if (typeof id !== 'string' || !NODE_ID.test(id) || seen.has(id) || ![row.posX, row.posY, row.posZ].every(Number.isFinite)) {
        skipped.nodes++;
        continue;
      }
      seen.add(id);
      const weight = Number.isFinite(row.nodeWeight) && row.nodeWeight > 0 ? row.nodeWeight : DEFAULT_NODE_WEIGHT;
      nodes.push(clean({ id, partId, pos: [row.posX, row.posY, row.posZ], weight, manual: true, options: options(row, NODE_SKIP, skipped) }));
    }
  }
  for (const name of included) {
    const partId = resolve(name);
    for (const row of tableRows(parts[name].beams, variables)) {
      if (!seen.has(row.id1) || !seen.has(row.id2) || row.id1 === row.id2) {
        skipped.beams++;
        continue;
      }
      const kind = row.beamType === '|SUPPORT' ? 'support' : 'edge';
      beams.push(clean({ id1: row.id1, id2: row.id2, partId, kind, options: options(row, BEAM_SKIP, skipped) }));
    }
    for (const row of tableRows(parts[name].triangles, variables)) {
      if (![row.id1, row.id2, row.id3].every((id) => seen.has(id))) {
        skipped.tris++;
        continue;
      }
      tris.push(clean({ ids: [row.id1, row.id2, row.id3], partId, options: options(row, TRI_SKIP, skipped) }));
    }
  }
  // Going from one configuration to another: what both have stays as you left it, and so does what you added.
  if (before) {
    const was = { nodes: new Set(), beams: new Set(), tris: new Set() };
    const all = { nodes: new Set(), beams: new Set(), tris: new Set() };
    const pair = (r) => [r.id1, r.id2].sort().join(' ');
    const three = (ids) => [...ids].sort().join(' ');
    for (const [name, body] of Object.entries(parts))
      for (const set of before.has(name) && included.includes(name) ? [was, all] : [all]) {
        for (const r of tableRows(body.nodes)) set.nodes.add(r.id);
        for (const r of tableRows(body.beams)) set.beams.add(pair(r));
        for (const r of tableRows(body.triangles)) set.tris.add(three([r.id1, r.id2, r.id3]));
      }
    const merge = (fresh, old, key, kind) => {
      const now = new Map(fresh.map((x) => [key(x), x]));
      const had = new Map(old.map((x) => [key(x), x]));
      // In both: as it is in the project, gone if it was deleted there.
      const out = fresh.filter((x) => !was[kind].has(key(x)) || had.has(key(x))).map((x) => (was[kind].has(key(x)) ? { ...had.get(key(x)), partId: x.partId } : x));
      for (const x of old) if (!now.has(key(x)) && !all[kind].has(key(x))) out.push(x);
      return out;
    };
    const keptParts = new Set(doc.parts.map((p) => p.id));
    nodes.splice(0, nodes.length, ...merge(nodes, doc.nodes, (n) => n.id, 'nodes').filter((n) => keptParts.has(n.partId)));
    const here = new Set(nodes.map((n) => n.id));
    beams.splice(0, beams.length, ...merge(beams, doc.beams, pair, 'beams').filter((b) => here.has(b.id1) && here.has(b.id2)));
    tris.splice(0, tris.length, ...merge(tris, doc.tris, (t) => three(t.ids), 'tris').filter((t) => t.ids.every((id) => here.has(id))));
  }
  const ignored = [...new Set([...doc.ignoredMeshes.filter((k) => !on.has(k)), ...ignore])];
  for (const k of ignore) delete assignments[k];
  // Parts sorted out for meshes that were then set aside are left empty: drop them.
  const used = new Set([...Object.values(assignments), ...nodes.map((n) => n.partId)]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of doc.parts)
      if (used.has(p.id))
        for (const up of [p.parentPartId, p.variantOf])
          if (up && !used.has(up)) {
            used.add(up);
            grew = true;
          }
  }
  let keep = doc.parts.filter((p) => used.has(p.id)).map((p) => ({ ...p }));
  const hasMeshes = (id) => Object.values(assignments).includes(id);
  const hasNodes = (id) => nodes.some((n) => n.partId === id);
  // Auto-classify can split one body into a "variant" (3-wheel / 4-wheel): when the base was left with no
  // meshes, the variant's meshes are the body, so they go back onto the base and the variant goes.
  for (const v of keep.filter((p) => p.variantOf)) {
    const base = keep.find((p) => p.id === v.variantOf);
    if (!base || hasMeshes(base.id) || !hasMeshes(v.id) || hasNodes(v.id)) continue;
    for (const [k, id] of Object.entries(assignments)) if (id === v.id) assignments[k] = base.id;
    base.displayName = v.displayName;
    keep = keep.filter((p) => p.id !== v.id);
  }
  // A part the game draws on other parts' nodes (lights, glass, grille…) has none of its own: it rides on its parent's.
  // One that came with nodes keeps them, even if its kind usually rides (the Pigeon's gauges have their own).
  // A part with no nodes anywhere above it (an exhaust sorted under an empty "Exhaust system") hangs on
  // the mod's part for what it's on in the game, or it has nothing to be bound to.
  const kept = new Set(keep.map((p) => p.id));
  const chain = (id) => {
    const out = [];
    for (let p = keep.find((x) => x.id === id); p && !out.includes(p.id); p = keep.find((x) => x.id === p.parentPartId)) out.push(p.id);
    return out;
  };
  const most = [...kept].filter(hasNodes).sort((a, b) => nodes.filter((n) => n.partId === b).length - nodes.filter((n) => n.partId === a).length)[0];
  for (const p of keep) {
    if (!hasMeshes(p.id) || chain(p.id).some(hasNodes)) continue;
    let up = null;
    for (let jp = Object.keys(partFor).find((n) => partFor[n] === p.id), i = 0; jp && !up && i < 64; jp = parentOf[jp], i++) if (kept.has(partFor[jp]) && hasNodes(partFor[jp]) && !chain(partFor[jp]).includes(p.id)) up = partFor[jp];
    up = up || (kept.has(body.id) && hasNodes(body.id) ? body.id : most);
    if (up && up !== p.id) p.parentPartId = up;
  }
  // Its lamps, needles, steering, mirrors, cameras: systems, each on the part that says it. Yours stay, and so does what you changed.
  const had = new Map((doc.systems || []).map((s) => [s.id, s]));
  const known = new Set(nodes.map((n) => n.id));
  const brought = included.flatMap((name) => {
    const id = `imported_${name}`;
    const partId = kept.has(partFor[name]) ? partFor[name] : body.id;
    if (before && before.has(name)) return had.has(id) ? [{ ...had.get(id), partId }] : [];
    const sections = systemSections(parts[name], variables, known);
    return Object.keys(sections).length ? [{ id, partId, label: name.slice(0, 80), sections }] : [];
  });
  const systems = [...(doc.systems || []).filter((s) => !s.id.startsWith('imported_') && (!s.partId || kept.has(s.partId))), ...brought];
  const proxyParts = { ...doc.proxy.parts };
  const settings = (role) => ({ mode: 'hull', detail: 0.5, symmetry: true, maxEdge: 0, minEdge: 0, inset: 0, bracing: 'none', attachment: 'bolted', massKg: null, role });
  for (const p of keep) {
    if (hasNodes(p.id)) proxyParts[p.id] = { ...(proxyParts[p.id] || settings('own')), role: 'own' };
    else if (p.parentPartId && hasMeshes(p.id)) proxyParts[p.id] = settings('rides');
  }
  await forge.project.update(label, [
    { op: 'replace', path: '/parts', value: keep },
    { op: 'replace', path: '/nodes', value: nodes },
    { op: 'replace', path: '/beams', value: beams },
    { op: 'replace', path: '/tris', value: tris },
    { op: 'replace', path: '/assignments', value: assignments },
    { op: 'replace', path: '/ignoredMeshes', value: ignored },
    { op: doc.systems ? 'replace' : 'add', path: '/systems', value: systems },
    { op: 'replace', path: '/proxy/parts', value: proxyParts },
    { op: 'replace', path: '/proxy/refNodes', value: refNodesOf(included.map((n) => parts[n]), nodes) },
    { op: 'replace', path: '/hinges', value: doc.hinges.filter((h) => kept.has(h.partId)) },
    ...(reference ? [{ op: 'replace', path: '/reference', value: reference }] : []),
  ]);
  return { nodes, beams, tris, skipped, ignore };
}

/**
 * The car's name: info.json's, or for the game's own cars (whose Name is a translation key such as
 * "vehiclesData.pigeon.Name", and whose translations an extension can't read) the folder's name.
 */
async function displayName(info, carId) {
  const name = typeof info.Name === 'string' ? info.Name : '';
  if (name && !/^vehiclesData\./.test(name)) return name;
  return carId.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * The car's refNodes (the game needs them to know front, left and up), from whichever imported part has
 * them (often the body, not the main part), with corners found when it leaves them out.
 */
function refNodesOf(list, nodes) {
  const known = new Set(nodes.map((n) => n.id));
  const row = list.map((p) => tableRows(p.refNodes)[0]).find((r) => r && ['ref', 'back', 'left', 'up'].every((k) => known.has(r[k])));
  if (!row) return null;
  // Front is -Y: the front-left and front-right extremes.
  const pick = (score) => nodes.reduce((best, n) => (score(n) > score(best) ? n : best)).id;
  const leftCorner = known.has(row.leftCorner) ? row.leftCorner : pick((n) => n.pos[0] - n.pos[1]);
  const rightCorner = known.has(row.rightCorner) ? row.rightCorner : pick((n) => -n.pos[0] - n.pos[1]);
  return { ref: row.ref, back: row.back, left: row.left, up: row.up, leftCorner, rightCorner };
}

// ---------------------------------------------------------------- jbeam helpers

/** A part's slots as { name, default } (slots and slots2 layouts). */
function slotsOf(part) {
  const out = [];
  for (const row of tableRows(part.slots)) if (typeof row.type === 'string') out.push({ name: row.type, default: typeof row.default === 'string' ? row.default : '', description: row.description });
  for (const row of tableRows(part.slots2)) if (typeof row.name === 'string') out.push({ name: row.name, default: typeof row.default === 'string' ? row.default : '', description: row.description });
  return out;
}

/** The default value of every tuning variable ($name → number). */
function variableDefaults(list) {
  const out = {};
  for (const part of list) for (const row of tableRows(part.variables)) if (typeof row.name === 'string' && Number.isFinite(row.default)) out[row.name.replace(/^\$/, '')] = row.default;
  return out;
}

/**
 * A jbeam table as objects: the header row names the columns, option rows
 * ({...}) carry on to every row after them, and a row may end with its own
 * options. "$variable" values become the variable's default.
 */
function tableRows(table, variables) {
  if (!Array.isArray(table) || !Array.isArray(table[0])) return [];
  const header = table[0].map((h) => String(h).replace(/:$/, '').replace(/^\[|\]$/g, ''));
  const running = {};
  const out = [];
  for (let i = 1; i < table.length; i++) {
    const row = table[i];
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      Object.assign(running, row);
      continue;
    }
    if (!Array.isArray(row)) continue;
    const obj = { ...running };
    header.forEach((h, k) => {
      if (k < row.length) obj[h] = row[k];
    });
    const last = row[row.length - 1];
    if (row.length > header.length && last && typeof last === 'object' && !Array.isArray(last)) Object.assign(obj, last);
    if (variables) for (const [k, v] of Object.entries(obj)) if (typeof v === 'string' && v[0] === '$' && v.slice(1) in variables) obj[k] = variables[v.slice(1)];
    out.push(obj);
  }
  return out;
}

/** What works on a car whose engine and wheels aren't here yet; the rest of its jbeam is in the Reference car panel. */
const SYSTEMS = ['glowMap', 'props', 'mirrors', 'hydros', 'torsionbars', 'thrusters', 'ropes', 'soundscape', 'sounds', 'cameraExternal', 'cameraChase', 'camerasInternal'];

/** Those sections of a part, with its tuning values worked in, and without rows on points that aren't here. */
function systemSections(part, variables, known) {
  const out = {};
  for (const name of SYSTEMS) {
    const v = settled(part[name], variables);
    if (!v || typeof v !== 'object') continue;
    if (!Array.isArray(v)) {
      if (Object.keys(v).length) out[name] = v;
      continue;
    }
    if (!Array.isArray(v[0])) continue;
    const points = v[0].flatMap((h, i) => (/:$/.test(String(h)) && !/\[/.test(String(h)) ? [i] : []));
    const rows = v.slice(1).filter((r) => !Array.isArray(r) || points.every((i) => typeof r[i] !== 'string' || r[i] === '' || known.has(r[i])));
    if (rows.some(Array.isArray)) out[name] = [v[0], ...rows];
  }
  return out;
}

/** "$x" as its value, "$=$x*2" with the value in it for the game to work out; undefined when it isn't known. */
function settled(v, variables) {
  if (typeof v === 'string') {
    if (v[0] !== '$') return v;
    if (/^\$\w+$/.test(v)) return variables[v.slice(1)];
    let all = true;
    const said = v.replace(/\$([A-Za-z_]\w*)/g, (_, k) => (k in variables ? `(${variables[k]})` : ((all = false), '')));
    return all ? said : undefined;
  }
  if (Array.isArray(v)) return v.map((x) => settled(x, variables) ?? '');
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, settled(x, variables)]).filter(([, x]) => x !== undefined));
}

/** The values the app can keep on a row: plain numbers, words and switches. */
function options(row, skip, skipped) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (skip.has(k) || !KEY.test(k)) continue;
    if (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && v.length <= 200) {
      if (v[0] === '$' || v[0] === '=') skipped.options++;
      else out[k] = v;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

// ---------------------------------------------------------------- small helpers

async function walk(dir, depth, prefix = '') {
  const out = [];
  for (const e of await forge.files.list(dir)) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.dir) {
      if (depth > 0) out.push(...(await walk(e.path, depth - 1, rel)));
    } else out.push({ ...e, rel });
  }
  return out;
}

function parseJson(text) {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    // BeamNG's files allow comments and trailing commas: strip them and try again.
    try {
      return JSON.parse(text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').replace(/,(\s*[}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
}

const sep = (p) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
const join = (a, b) => (a.endsWith('/') || a.endsWith('\\') ? a + b : a + sep(a) + b);
const dirname = (p) => p.replace(/[\\/][^\\/]*$/, '');
const basename = (p) => p.split(/[\\/]/).pop();
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'vehicle';
/** A mesh's name without the suffix the importer adds to repeats ("door_FR.001" → "door_FR"). */
const baseName = (n) => String(n).replace(/\.\d{3}$/, '');
