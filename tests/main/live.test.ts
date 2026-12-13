import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { launchArgs, LiveLink } from '../../src/main/beamng/live';
import { LIVE_CHANNELS, LIVE_FOLDER, LIVE_STALE_S, type LiveAsk } from '@shared/ingame/live';

/** What jbeamForge.lua does: answers a request it hasn't answered yet. */
function game(dir: string, answer: (a: LiveAsk) => unknown) {
  let done = 0;
  const asked: string[] = [];
  const timer = setInterval(() => {
    void (async () => {
      const a = JSON.parse(await readFile(join(dir, 'ask.json'), 'utf8').catch(() => '{}')) as LiveAsk;
      if (!a.channel || a.id === done) return;
      done = a.id;
      asked.push(a.channel);
      await writeFile(join(dir, 'said.json'), JSON.stringify({ at: Date.now() / 1000, level: 'smallgrid', model: 'mine', id: a.id, reply: JSON.stringify(answer(a)) }));
    })();
  }, 15);
  return { asked, stop: () => clearInterval(timer) };
}

describe('the desktop app and the running game', () => {
  let user = '';
  let link: LiveLink;
  let fake: ReturnType<typeof game> | null = null;
  const dir = () => join(user, ...LIVE_FOLDER.split('/'));
  beforeEach(async () => {
    user = await mkdtemp(join(tmpdir(), 'live-'));
    link = new LiveLink(user, () => Promise.resolve(false), 400);
    fake = null;
  });
  afterEach(async () => {
    fake?.stop();
    await link.stop();
    await new Promise((r) => setTimeout(r, 40));
    await rm(user, { recursive: true, force: true });
  });

  it('asks one thing at a time and gets each one’s own answer', async () => {
    await link.start();
    fake = game(dir(), (a) => ({ ok: true, value: [a.channel, JSON.parse(a.req!)] }));
    const all = await Promise.all([link.call('mods:refresh', null), link.call('vehicle:spawn', { model: 'mine' }), link.call('vehicle:model', undefined)]);
    expect(all).toEqual([
      ['mods:refresh', {}],
      ['vehicle:spawn', { model: 'mine' }],
      ['vehicle:model', {}],
    ]);
    expect(fake.asked).toEqual(['mods:refresh', 'vehicle:spawn', 'vehicle:model']);
    expect(await link.status()).toEqual({ running: true, connected: true, level: 'smallgrid', model: 'mine' });
  });

  it('says what the game said went wrong, and carries on', async () => {
    await link.start();
    fake = game(dir(), (a) => (a.channel === 'live:level' ? { ok: false, error: { message: 'This game has no map called moon' } } : { ok: true }));
    await expect(link.call('live:level', { level: 'moon' })).rejects.toThrow('no map called moon');
    expect(await link.call('vehicle:model', {})).toBeNull();
  });

  it('gives up on a game that isn’t there, and takes the request back', async () => {
    await link.start();
    await expect(link.call('vehicle:spawn', { model: 'mine' })).rejects.toThrow('isn’t running');
    await link.stop();
    await link.start();
    expect((JSON.parse(await readFile(join(dir(), 'ask.json'), 'utf8')) as LiveAsk).channel).toBeUndefined();
    expect((await link.status()).connected).toBe(false);
  });

  it('leaves nothing for the game to answer once stopped', async () => {
    await link.start();
    await link.stop();
    await expect(stat(join(dir(), 'ask.json'))).rejects.toThrow();
    await expect(link.call('vehicle:model', {})).rejects.toThrow('isn’t linked');
  });

  it('tells the game its user folder only when it isn’t the usual one', () => {
    expect(launchArgs('C:\\U\\BeamNG.drive\\current', 'c:/u/beamng.drive/current')).toEqual([]);
    expect(launchArgs(join('D:', 'test', 'current'), 'c:/u/beamng.drive/current')).toEqual(['-userpath', join('D:', 'test')]);
  });

  it('may ask the same things on both sides', () => {
    const lua = readFileSync('ingame/mod/lua/ge/extensions/jbeamForge.lua', 'utf8');
    const block = /for _, name in ipairs\(\{([\s\S]*?)\}\) do liveMay/.exec(lua)![1]!;
    expect([...block.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual([...LIVE_CHANNELS].sort());
    for (const c of LIVE_CHANNELS) expect(lua).toContain(`channels['${c}'] = function`);
    expect(lua).toContain(`local LIVE_STALE = ${LIVE_STALE_S}`);
  });
});
