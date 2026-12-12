#!/usr/bin/env node
/**
 * Publish a built download library (npm run build-content-repos) to the app's own repository:
 *
 *   node scripts/dev/publish-content.mjs <built folder> [--repo Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool] [--branch downloads] [--dry]
 *
 * - The big kinds (textures, meshes) keep their zips on a GitHub release, content-<version>, so they
 *   stay out of the repository's history; each manifest item gets the zip's release URL.
 * - The small kind (scripts) keeps its zips in the branch, as before.
 * - The branch (default "downloads") is replaced by one commit holding <kind>/manifest.json,
 *   <kind>/README.md and the scripts' items/, and the release is tagged on that commit.
 *
 * Needs git push access to the repository and the GitHub CLI (gh) for the release. The Downloads
 * workflow (.github/workflows/downloads.yml) runs it with the repository's own token.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const built = resolve(process.argv[2] ?? '');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const repo = arg('repo', 'Connor-Moyle/jbeam-forge---Beam-NG-Car-creation-Tool');
const branch = arg('branch', 'downloads');
const dry = process.argv.includes('--dry');
const RELEASED = ['textures', 'meshes'];
const KINDS = ['textures', 'meshes', 'scripts'];

const manifests = Object.fromEntries(KINDS.map((k) => [k, JSON.parse(readFileSync(join(built, k, 'manifest.json'), 'utf8'))]));
const version = manifests.textures.version;
const tag = `content-${version}`;
const assetName = (kind, item) => `${kind}-${item.id}.zip`;
for (const kind of RELEASED) for (const item of manifests[kind].items) item.url = `https://github.com/${repo}/releases/download/${tag}/${assetName(kind, item)}`;

// The branch: manifests and guides; the scripts' zips too.
const work = mkdtempSync(join(tmpdir(), 'jbforge-downloads-'));
const git = (...a) => execFileSync('git', a, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
git('init', '-q', '-b', branch);
for (const kind of KINDS) {
  cpSync(join(built, kind, 'README.md'), join(work, kind, 'README.md'), { recursive: true });
  writeFileSync(join(work, kind, 'manifest.json'), `${JSON.stringify(manifests[kind], null, 1)}\n`);
  if (!RELEASED.includes(kind)) cpSync(join(built, kind, 'items'), join(work, kind, 'items'), { recursive: true });
}
writeFileSync(
  join(work, 'README.md'),
  `# JBeam Forge downloads (${version})\n\nBuilt by \`scripts/dev/publish-content.mjs\`; never edited by hand. The app's Downloads window reads\n<kind>/manifest.json here. Material and mesh zips are files of the release [${tag}](https://github.com/${repo}/releases/tag/${tag});\nthe scripts' zips are in scripts/items.\n`,
);
git('add', '-A');
git('commit', '-q', '-m', `Downloads ${version}: ${KINDS.map((k) => `${manifests[k].items.length} ${k}`).join(', ')}`);
const sha = git('rev-parse', 'HEAD');
console.log(`branch ${branch}: ${sha}`);
if (dry) {
  console.log(`dry run: ${work}`);
  process.exit(0);
}
// In GitHub Actions the workflow's token (GH_TOKEN) does the push; elsewhere git's own credentials.
const auth = process.env.GH_TOKEN && process.env.GITHUB_ACTIONS ? `x-access-token:${process.env.GH_TOKEN}@` : '';
git('push', '-f', `https://${auth}github.com/${repo}.git`, `${branch}:refs/heads/${branch}`);

// The release with every material and mesh zip (made once; files already there are skipped).
const gh = (...a) => execFileSync('gh', a, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 }).toString();
let release;
try {
  release = JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`));
} catch {
  release = JSON.parse(
    gh('api', `repos/${repo}/releases`, '-X', 'POST', '-f', `tag_name=${tag}`, '-f', `target_commitish=${sha}`, '-f', `name=Downloads ${version} (textures and meshes)`, '-f', 'make_latest=false', '-f', `body=The files the app's Downloads window installs (textures and meshes). Not an app release: get JBeam Forge from the latest v… release.`),
  );
}
const have = new Set();
for (let page = 1; ; page++) {
  const batch = JSON.parse(gh('api', `repos/${repo}/releases/${release.id}/assets?per_page=100&page=${page}`));
  for (const a of batch) have.add(a.name);
  if (batch.length < 100) break;
}
let uploaded = 0;
for (const kind of RELEASED)
  for (const item of manifests[kind].items) {
    const name = assetName(kind, item);
    if (have.has(name)) continue;
    const file = join(built, kind, item.path);
    if (statSync(file).size !== item.size) throw new Error(`${file} doesn't match its manifest`);
    for (let attempt = 1; ; attempt++) {
      try {
        gh('api', `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, '-X', 'POST', '-H', 'Content-Type: application/zip', '--input', file);
        break;
      } catch (err) {
        if (attempt >= 4) throw err;
      }
    }
    uploaded++;
    if (uploaded % 25 === 0) console.log(`uploaded ${uploaded}`);
  }
console.log(`release ${tag}: ${uploaded} uploaded, ${have.size} already there`);
rmSync(work, { recursive: true, force: true });
void readdirSync;
