import { mkdirSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '@shared/jbeam/parse';
import { indexDae, meshSources, partsOf, planSets, safe, subsetDae, subsetMaterials, type DaeDoc, type PartObject } from '@shared/beamng/cutSets';
import { withZip, ZipReader } from './zip';

/**
 * Suspension, brake and steering meshes from the user's own BeamNG.drive
 * install, as objects. Each stock part's flexbodies name its meshes; those
 * nodes are cut out of the car's DAE into a small DAE per object (kept in
 * userData, never shipped), so adding one or drawing its preview doesn't
 * mean reading the whole car.
 */

/** Material name (and mapTo) → its colour texture, from a zip's *.materials.json files. */
async function materialTextures(zip: ZipReader): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const e of (await zip.entries()).filter((x) => /materials\.json$/i.test(x.name))) {
    let doc: JbeamValue;
    try {
      doc = parseJbeam(await zip.readText(e.name)).value;
    } catch {
      continue;
    }
    if (!isJbeamObject(doc)) continue;
    for (const [key, mat] of Object.entries(doc)) {
      if (!isJbeamObject(mat) || !Array.isArray(mat.Stages)) continue;
      let tex: string | null = null;
      for (const stage of mat.Stages) {
        if (!isJbeamObject(stage)) continue;
        const t = stage.baseColorMap ?? stage.colorMap ?? stage.diffuseMap;
        if (typeof t === 'string' && t) {
          tex = t.replace(/^\//, '');
          break;
        }
      }
      if (!tex) continue;
      for (const n of [key, mat.name, mat.mapTo]) if (typeof n === 'string' && !out.has(n.toLowerCase())) out.set(n.toLowerCase(), tex);
    }
  }
  return out;
}

/**
 * Textures the cut-out parts use, copied once into <out>/_textures/<path in the game>. Every
 * object/set DAE sits three folders below <out>, so it refers to them as ../../../_textures/….
 */
class TextureStore {
  private readonly placed = new Map<string, string | null>();
  constructor(
    private readonly out: string,
    private readonly common: ZipReader | null,
  ) {}

  private readonly indexes = new WeakMap<ZipReader, Promise<Map<string, string>>>();

  /** The zip's entry for a texture path: exact, any case, or the .dds the game converted it to. */
  private async entry(zip: ZipReader, path: string): Promise<string | null> {
    let index = this.indexes.get(zip);
    if (!index) {
      index = zip.entries().then((es) => new Map(es.map((e) => [e.name.toLowerCase(), e.name])));
      this.indexes.set(zip, index);
    }
    const map = await index;
    const lower = path.toLowerCase();
    return map.get(lower) ?? map.get(lower.replace(/\.[a-z0-9]+$/, '.dds')) ?? null;
  }

  async place(zipPath: string, zip: ZipReader): Promise<string | null> {
    const key = zipPath.toLowerCase();
    let found = this.placed.get(key);
    if (found === undefined) {
      found = null;
      for (const source of [zip, this.common]) {
        if (!source) continue;
        try {
          const name = await this.entry(source, zipPath);
          if (!name) continue;
          const target = join(this.out, '_textures', name);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, await source.readBuffer(name, 256 * 1024 * 1024));
          found = name;
          break;
        } catch {
          // unreadable texture: the part stays plain
        }
      }
      this.placed.set(key, found);
    }
    return found ? `../../../_textures/${found}` : null;
  }

  /** Texture URLs (relative to a part's DAE) for these materials. */
  async lookup(materials: readonly string[], index: ReadonlyMap<string, string>, zip: ZipReader): Promise<(m: string) => string | null> {
    const urls = new Map<string, string>();
    for (const m of materials) {
      const path = index.get(m.toLowerCase());
      const url = path ? await this.place(path, zip) : null;
      if (url) urls.set(m, url);
    }
    return (m) => urls.get(m) ?? null;
  }
}

const SHADES: Record<string, string> = {
  Brakes: '0.42 0.41 0.40',
  Hubcaps: '0.75 0.75 0.76',
  'Springs & Dampers': '0.55 0.12 0.10',
};

// ---------------------------------------------------------------- the whole install

type Translate = (key: string) => string;

/** The game's English names ("vehiclesData.etk800.Name" → "800-Series"); keys pass through when missing. */
async function translations(installDir: string): Promise<Translate> {
  try {
    const text = await readFile(join(installDir, 'locales', 'translations', 'en-US', 'vehiclesGenerated.translation.json'), 'utf8');
    const map = JSON.parse(text) as Record<string, unknown>;
    return (key) => (typeof map[key] === 'string' ? map[key] : key);
  } catch {
    return (key) => key;
  }
}

/** "ETK 800-Series", "Gavril D-Series"… from info.json (brand + translated name). */
async function vehicleName(zip: ZipReader, vehicle: string, t: Translate): Promise<string> {
  return (await vehicleInfo(zip, vehicle, t)).name;
}

async function vehicleInfo(zip: ZipReader, vehicle: string, t: Translate): Promise<{ name: string; brand: string; type?: string; weight?: number }> {
  try {
    const info = parseJbeam(await zip.readText(`vehicles/${vehicle}/info.json`)).value;
    if (isJbeamObject(info) && typeof info.Name === 'string') {
      const name = t(info.Name);
      const brand = typeof info.Brand === 'string' ? info.Brand : '';
      const type = typeof info.Type === 'string' ? info.Type : undefined;
      // What the car weighs as the game ships it (its default configuration): what its springs are sized for.
      let weight: number | undefined;
      if (typeof info.default_pc === 'string') {
        try {
          const config = parseJbeam(await zip.readText(`vehicles/${vehicle}/info_${info.default_pc}.json`)).value;
          if (isJbeamObject(config) && typeof config.Weight === 'number' && config.Weight > 0) weight = config.Weight;
        } catch {
          // no info for the default configuration
        }
      }
      if (!name.startsWith('vehiclesData.')) return { name: brand && !name.startsWith(brand) ? `${brand} ${name}` : name, brand, ...(type ? { type } : {}), ...(weight ? { weight } : {}) };
    }
  } catch {
    // no info.json (common parts, props)
  }
  if (vehicle === 'common') return { name: 'Shared', brand: '' };
  return { name: vehicle.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), brand: '' };
}

async function daesOf(zip: ZipReader): Promise<DaeDoc[]> {
  const docs: DaeDoc[] = [];
  for (const e of (await zip.entries()).filter((x) => x.name.toLowerCase().endsWith('.dae'))) {
    try {
      docs.push(indexDae(await zip.readText(e.name, 512 * 1024 * 1024)));
    } catch {
      // unreadable or too large: its meshes just won't be found
    }
  }
  return docs;
}

async function allParts(zip: ZipReader): Promise<Map<string, JbeamObject>> {
  const map = new Map<string, JbeamObject>();
  for (const e of (await zip.entries()).filter((x) => x.name.endsWith('.jbeam'))) {
    try {
      const doc = parseJbeam(await zip.readText(e.name)).value;
      if (!isJbeamObject(doc)) continue;
      for (const [name, body] of Object.entries(doc)) if (isJbeamObject(body) && !map.has(name)) map.set(name, body);
    } catch {
      // unreadable jbeam: skip
    }
  }
  return map;
}

/**
 * Complete suspensions of one vehicle, as the game fits them (the part and
 * its slot defaults): <out>/<vehicle>/<part>/set.json + set.dae +
 * jbeam.json (the parts' definitions, for bringing the jbeam over), and the
 * brand logo.
 */
async function writeSets(
  zip: ZipReader,
  vehicle: string,
  info: { name: string; brand: string; type?: string; weight?: number },
  commonParts: ReadonlyMap<string, JbeamObject>,
  brandLogos: ReadonlyMap<string, Buffer>,
  locate: (mesh: string) => DaeDoc | undefined,
  out: string,
  textures: TextureStore,
  materialIndex: ReadonlyMap<string, string>,
): Promise<void> {
  const own = await allParts(zip);
  let logo: Buffer | null = brandLogos.get(info.brand.toLowerCase()) ?? null;
  if (!logo) {
    try {
      logo = await zip.readBuffer(`vehicles/${vehicle}/logo.png`);
    } catch {
      logo = null;
    }
  }
  if (logo) {
    mkdirSync(join(out, '_logos'), { recursive: true });
    writeFileSync(join(out, '_logos', `${vehicle}.png`), logo);
  }


  for (const plan of planSets(vehicle, info, own, commonParts)) {
    const sources = meshSources(plan.meshes, locate);
    const dae = sources.length ? subsetDae(sources, plan.shade, await textures.lookup(subsetMaterials(sources), materialIndex, zip)) : null;
    if (!dae) continue;
    const dir = join(out, vehicle, safe(plan.part));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, plan.meshFile), dae);
    for (const [file, text] of Object.entries(plan.files)) writeFileSync(join(dir, file), text);
    writeFileSync(join(dir, 'set.json'), JSON.stringify({ ...plan.set, logo: logo ? `../../_logos/${vehicle}.png` : null }, null, 1));
  }
}

async function readableZip(path: string): Promise<boolean> {
  try {
    await withZip(path, async (zip) => void (await zip.entries()));
    return true;
  } catch {
    return false;
  }
}

/**
 * Write every suspension-area part of every stock vehicle as an object
 * (<out>/BeamNG/<Category>/<Vehicle · Part>/object.json + <part>.dae).
 * Parts with the same meshes (tuned variants) become one object.
 */
export async function buildPartObjects(installDir: string, out: string, onVehicle?: (name: string) => void): Promise<number> {
  const root = join(installDir, 'content', 'vehicles');
  const zips = (await readdir(root)).filter((z) => z.toLowerCase().endsWith('.zip'));
  const t = await translations(installDir);
  const common = zips.includes('common.zip') ? await withZip(join(root, 'common.zip'), daesOf) : [];
  const commonParts = zips.includes('common.zip') ? await withZip(join(root, 'common.zip'), allParts) : new Map<string, JbeamObject>();
  const brandLogos = zips.includes('common.zip')
    ? await withZip(join(root, 'common.zip'), async (zip) => {
        const logos = new Map<string, Buffer>();
        for (const e of (await zip.entries()).filter((x) => /vehicles\/common\/brand_[^/]+\.png$/i.test(x.name))) logos.set(e.name.replace(/^.*brand_|\.png$/gi, '').toLowerCase(), await zip.readBuffer(e.name));
        return logos;
      })
    : new Map<string, Buffer>();
  let count = 0;
  const taken = new Set<string>();
  const commonZip = zips.includes('common.zip') ? await ZipReader.open(join(root, 'common.zip')) : null;
  const textures = new TextureStore(out, commonZip);
  const commonMaterials = commonZip ? await materialTextures(commonZip) : new Map<string, string>();
  try {
    for (const z of zips) {
      const vehicle = z.replace(/\.zip$/i, '');
      // One unreadable zip (a broken download, a stray file) mustn't stop the rest from being read.
      if (!(await readableZip(join(root, z)))) continue;
      await withZip(join(root, z), async (zip) => {
        const parts: PartObject[] = [];
        const name = await vehicleName(zip, vehicle, t);
        for (const e of (await zip.entries()).filter((x) => x.name.endsWith('.jbeam'))) {
          try {
            const doc = parseJbeam(await zip.readText(e.name)).value;
            if (isJbeamObject(doc)) parts.push(...partsOf(doc, vehicle, name));
          } catch {
            // a jbeam the lenient parser can't read: skip it
          }
        }
        onVehicle?.(name);
        const own = vehicle === 'common' ? common : await daesOf(zip);
        const locate = (mesh: string) => own.find((d) => d.nodes.has(mesh)) ?? common.find((d) => d.nodes.has(mesh));
        // The car's own materials first, then the shared ones.
        const materialIndex = new Map([...commonMaterials, ...(vehicle === 'common' ? [] : await materialTextures(zip))]);
        // Sets first: a car with no suspension objects still has panels, engines and gearboxes.
        if (vehicle !== 'common') await writeSets(zip, vehicle, await vehicleInfo(zip, vehicle, t), commonParts, brandLogos, locate, join(out, 'sets'), textures, materialIndex);
        if (!parts.length) return;
        const seen = new Set<string>();
        for (const p of parts) {
          const key = [...p.meshes].sort().join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          const sources: { doc: DaeDoc; names: string[] }[] = [];
          for (const mesh of p.meshes) {
            const doc = own.find((d) => d.nodes.has(mesh)) ?? common.find((d) => d.nodes.has(mesh));
            if (!doc) continue;
            const s = sources.find((x) => x.doc === doc);
            if (s) s.names.push(mesh);
            else sources.push({ doc, names: [mesh] });
          }
          const dae = sources.length ? subsetDae(sources, SHADES[p.category] ?? '0.5 0.5 0.52', await textures.lookup(subsetMaterials(sources), materialIndex, zip)) : null;
          if (!dae) continue;
          let title = safe(`${p.vehicleName} · ${p.partName}`);
          for (let i = 2; taken.has(`${p.category}/${title}`.toLowerCase()); i++) title = safe(`${p.vehicleName} · ${p.partName} ${i}`);
          taken.add(`${p.category}/${title}`.toLowerCase());
          const dir = join(out, 'BeamNG', p.category, title);
          mkdirSync(dir, { recursive: true });
          const meshFile = `${p.part}.dae`;
          writeFileSync(join(dir, meshFile), dae);
          writeFileSync(
            join(dir, 'object.json'),
            JSON.stringify({ version: 1, name: title, category: p.category, group: 'BeamNG', mesh: meshFile, material: null, gameMaterials: true, source: `${vehicle}: ${p.part}`, credit: 'BeamNG (from your install)' }, null, 2),
          );
          count++;
        }
      });
    }
  } finally {
    commonZip?.close();
  }
  return count;
}

/**
 * Engines and gearboxes (and suspensions, panels) from a car mod outside the
 * install: a car exported from Automation (Camso), or any car mod zip. The
 * mod's vehicles are read the same way as the game's, with the install's
 * common parts and meshes when the install is known (exports lean on them).
 * Sets land in `<out>/sets/<vehicle>/…`; the vehicles found are returned.
 */
export async function importModSets(modZip: string, installDir: string | null, out: string, fallbackBrand = 'Automation'): Promise<string[]> {
  const commonPath = installDir ? join(installDir, 'content', 'vehicles', 'common.zip') : null;
  const hasCommon = !!commonPath && (await readableZip(commonPath));
  const common = hasCommon ? await withZip(commonPath, daesOf) : [];
  const commonParts = hasCommon ? await withZip(commonPath, allParts) : new Map<string, JbeamObject>();
  const commonZip = hasCommon ? await ZipReader.open(commonPath) : null;
  const t = installDir ? await translations(installDir) : (key: string) => key;
  const textures = new TextureStore(out, commonZip);
  const commonMaterials = commonZip ? await materialTextures(commonZip) : new Map<string, string>();
  const found: string[] = [];
  try {
    await withZip(modZip, async (zip) => {
      // Folder names become folders here: only plain names (a crafted zip can't climb out with "..").
      const vehicles = [...new Set((await zip.entries()).map((e) => /^vehicles\/([^/]+)\/.+\.jbeam$/i.exec(e.name)?.[1]).filter((v): v is string => !!v && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}$/.test(v) && !v.includes('..') && v.toLowerCase() !== 'common'))];
      if (!vehicles.length) throw new Error('No car in this file: an Automation export is a zip with a vehicles/<name>/ folder (in BeamNG’s mods folder).');
      const own = await daesOf(zip);
      const locate = (mesh: string) => own.find((d) => d.nodes.has(mesh)) ?? common.find((d) => d.nodes.has(mesh));
      const materialIndex = new Map([...commonMaterials, ...(await materialTextures(zip))]);
      for (const vehicle of vehicles) {
        const info = await vehicleInfo(zip, vehicle, t);
        await writeSets(zip, vehicle, { name: info.name || vehicle, brand: info.brand && info.brand !== 'Other' ? info.brand : fallbackBrand, ...(info.type ? { type: info.type } : {}), ...(info.weight ? { weight: info.weight } : {}) }, commonParts, new Map(), locate, join(out, 'sets'), textures, materialIndex);
        found.push(vehicle);
      }
    });
  } finally {
    commonZip?.close();
  }
  return found;
}
