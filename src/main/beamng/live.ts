import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { LIVE_FOLDER, readSaid, type LiveAsk, type LiveChannel, type LiveSaid, type LiveStatus } from '@shared/ingame/live';

/**
 * The running game, from the desktop app (see shared/ingame/live.ts): starting it, and asking
 * JBeam Forge inside it for things, one at a time.
 */

const EXE = 'BeamNG.drive.x64.exe';
/** The game answers each frame; loading a map can hold it up for a while. */
const ANSWER_MS = 20_000;
const LOOK_MS = 60;
/** Nothing said for this long: not there (or loading a map). */
const QUIET_MS = 5_000;

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Whether the game runs (Windows; elsewhere only its answers say so). */
export function gameRuns(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((done) => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${EXE}`, '/NH'], { windowsHide: true }, (err, out) => done(!err && out.includes(EXE)));
  });
}

/** The game's own user folder, unless another one is set: then it's told which. */
export function launchArgs(userDir: string, usual: string | null): string[] {
  const same = !!usual && userDir.replace(/[\\/]+/g, '/').toLowerCase() === usual.replace(/[\\/]+/g, '/').toLowerCase();
  return same || basename(userDir).toLowerCase() !== 'current' ? [] : ['-userpath', dirname(userDir)];
}

export async function launchGame(installDir: string, args: readonly string[]): Promise<void> {
  const exe = join(installDir, 'Bin64', EXE);
  if (!(await stat(exe).catch(() => null))) throw new Error(`The game’s program isn’t in ${installDir}. Set BeamNG’s folder in Settings → BeamNG.`);
  await new Promise<void>((done, fail) => {
    const game = spawn(exe, args, { cwd: installDir, detached: true, stdio: 'ignore' });
    game.once('error', fail);
    game.once('spawn', () => {
      // Its own program from here on: closing JBeam Forge leaves it running.
      game.unref();
      done();
    });
  });
}

export class LiveLink {
  private id = Date.now() % 1_000_000_000;
  private asking: Partial<LiveAsk> = {};
  private beat: ReturnType<typeof setInterval> | null = null;
  private turn: Promise<unknown> = Promise.resolve();
  private readonly dir: string;

  constructor(
    readonly userDir: string,
    private readonly runs: () => Promise<boolean> = gameRuns,
    private readonly answerMs = ANSWER_MS,
  ) {
    this.dir = join(userDir, ...LIVE_FOLDER.split('/'));
  }

  /** Let the game know we're here, until stop(). */
  async start(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await this.put();
    this.beat ??= setInterval(() => void this.put().catch(() => undefined), 3000);
  }

  async stop(): Promise<void> {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    await rm(join(this.dir, 'ask.json'), { force: true }).catch(() => undefined);
  }

  get started(): boolean {
    return this.beat !== null;
  }

  private async put(): Promise<void> {
    const ask: LiveAsk = { alive: Math.floor(Date.now() / 1000), id: this.id, ...this.asking };
    const to = join(this.dir, 'ask.json');
    const part = `${to}.${Math.random().toString(36).slice(2, 8)}.part`;
    await writeFile(part, JSON.stringify(ask));
    // In one go, so the game never reads half of it. It may be reading the old one right now: again, then.
    for (let i = 0; ; i++) {
      try {
        return await rename(part, to);
      } catch (err) {
        if (i >= 60) {
          await rm(part, { force: true });
          throw err;
        }
        await pause(Math.min(25 + i * 5, 100));
      }
    }
  }

  private async said(): Promise<LiveSaid | null> {
    return readSaid(await readFile(join(this.dir, 'said.json'), 'utf8').catch(() => ''));
  }

  async status(): Promise<LiveStatus> {
    const s = await this.said();
    const fresh = !!s && this.started && Date.now() - s.at * 1000 < QUIET_MS;
    return { running: fresh || (await this.runs()), connected: fresh, level: (fresh && s.level) || null, model: (fresh && s.model) || null };
  }

  /** Ask, and wait for the answer. One at a time: the next waits for this one. */
  call(channel: LiveChannel, req: unknown): Promise<unknown> {
    const next = this.turn.then(() => this.ask(channel, req));
    this.turn = next.catch(() => undefined);
    return next;
  }

  private async ask(channel: LiveChannel, req: unknown): Promise<unknown> {
    if (!this.started) throw new Error('The game isn’t linked. Start it from Testing → In the real game.');
    this.id++;
    this.asking = { channel, req: JSON.stringify(req ?? {}) };
    await this.put();
    const until = Date.now() + this.answerMs;
    while (Date.now() < until) {
      const s = await this.said();
      if (s?.id === this.id && s.reply) {
        const r = JSON.parse(s.reply) as { ok: boolean; value?: unknown; error?: { message?: string } };
        if (!r.ok) throw new Error(r.error?.message ?? 'The game could not do that.');
        return r.value ?? null;
      }
      await pause(LOOK_MS);
    }
    // Not to be done minutes later, when the game comes back.
    this.asking = {};
    throw new Error((await this.runs()) ? 'The game didn’t answer. It may be loading: try again in a moment.' : 'BeamNG.drive isn’t running any more.');
  }
}
