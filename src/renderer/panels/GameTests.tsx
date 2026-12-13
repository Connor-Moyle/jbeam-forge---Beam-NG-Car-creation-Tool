import { useEffect, useState } from 'react';
import { Play, ShieldCheck } from 'lucide-react';
import { useProjectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { gameApi, testInGame } from '@ingame/currentCar';
import { useLiveCar } from '@ingame/liveCar';
import { CHECKS, checkLines, type CheckId, type CheckResult } from '@shared/ingame/checks';
import { Badge } from '@renderer/ui/components/Badge';
import { Button } from '@renderer/ui/components/Button';
import { FieldGroup } from '@renderer/ui/components/Field';
import { ScrollArea } from '@renderer/ui/components/ScrollArea';
import { LiveTuning } from './LiveTuning';
import styles from './TestResultsPanel.module.css';

/**
 * Testing, inside the game. The desktop app tests a car in its own physics sandbox, in a web
 * worker; the game's interface allows no workers and needs none, with the real physics right here:
 * the car is driven, checked one thing at a time, and read live.
 */

interface Wheel {
  name: string;
  load?: number;
}
interface Telemetry {
  error?: string;
  weight?: number;
  nodes?: number;
  beams?: number;
  wheelbase?: number;
  cogHeight?: number;
  speed?: number;
  rpm?: number;
  wheels?: Wheel[];
}

const POLL_MS = 1000;

export function GameTests() {
  return (
    <ScrollArea className={styles.scroll}>
      <div className={styles.panel} data-testid="game-tests">
        <YourCar />
        <GameTestGroups />
      </div>
    </ScrollArea>
  );
}

function YourCar() {
  const slug = useProjectStore((s) => s.doc?.meta.slug);
  const hasStructure = useProjectStore((s) => (s.doc?.nodes.length ?? 0) > 0);
  const mine = useLiveCar((s) => s.here) && !!slug;
  return (
    <FieldGroup title="Your car">
      <p className={styles.hint}>
        {!hasStructure
          ? 'Press Generate in the toolbar to give it a structure, then drive it here.'
          : mine
            ? 'You’re in it. Drive it again after a change to put the new version on the map.'
            : 'Install it as it is now and get in, in the game’s own physics.'}
      </p>
      {hasStructure && (
        <div className={styles.buttons}>
          <Button size="sm" variant="primary" icon={Play} onClick={() => void testInGame()} data-testid="game-tests-drive">
            {mine ? 'Drive the new version' : 'Drive it'}
          </Button>
        </div>
      )}
    </FieldGroup>
  );
}

/** The checks, the tuning and the figures of the car in the game: here in the game, and on the desktop when it's linked to one. */
export function GameTestGroups() {
  const [car, setCar] = useState<Telemetry | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [status, setStatus] = useState<{ stage: string; checks: Record<string, CheckResult> } | null>(null);

  useEffect(() => {
    let live = true;
    const read = async () => {
      const g = gameApi();
      if (!g?.telemetry || !g.checksStatus || !g.model) return;
      try {
        const [t, s, m] = [await g.telemetry(), await g.checksStatus(), await g.model()];
        if (!live) return;
        setCar(t as Telemetry | null);
        setStatus(s);
        setModel(m);
      } catch {
        // the game is between maps: the next look will do
      }
    };
    void read();
    const timer = setInterval(() => void read(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const running = !!status && status.stage !== 'done';
  const check = async (only: CheckId[]) => {
    const g = gameApi();
    if (!g?.checks) return;
    try {
      await g.checks(0, only);
      useUiStore.getState().pushStatus('Checking the car you’re in. F10 shows it; the results come back here.', 'info', 7000);
    } catch (err) {
      useUiStore.getState().pushStatus(err instanceof Error ? err.message : String(err), 'danger', 8000);
    }
  };
  const lines = checkLines(status?.checks ?? {});

  return (
    <>
        <FieldGroup title="Check the car you’re in">
          <div className={styles.buttons}>
            <Button size="sm" icon={ShieldCheck} onClick={() => void check([])} disabled={running || !model} data-testid="game-check-all">
              All of them
            </Button>
            {CHECKS.map((c) => (
              <Button key={c.id} size="sm" title={c.title} onClick={() => void check([c.id])} disabled={running || !model} data-testid={`game-check-${c.id}`}>
                {c.label}
              </Button>
            ))}
          </div>
          {running && <p className={styles.hint}>Running the checks…</p>}
          {lines.length > 0 && (
            <ul className={styles.list} data-testid="game-check-results">
              {lines.map((l) => (
                <li key={l.name}>
                  <Badge tone={l.none ? 'neutral' : l.pass ? 'success' : 'danger'}>{l.none ? 'none' : l.pass ? 'pass' : 'fail'}</Badge> {l.name}: {l.text}
                </li>
              ))}
            </ul>
          )}
        </FieldGroup>
        <LiveTuning model={model} />
        <FieldGroup title={model ? `Live: ${model}` : 'Live'}>
          {!car || car.error || !model ? (
            <p className={styles.hint}>{model ? (car?.error ?? 'Reading the car…') : 'Get in a car to see its weight, balance and wheel loads.'}</p>
          ) : (
            <>
              <div className={styles.stats} data-testid="game-live">
                <span>{Math.round((car.speed ?? 0) * 3.6)} km/h</span>
                <span>{Math.round(car.rpm ?? 0).toLocaleString()} rpm</span>
                <span>{Math.round(car.weight ?? 0).toLocaleString()} kg</span>
                <span>
                  {(car.nodes ?? 0).toLocaleString()} nodes · {(car.beams ?? 0).toLocaleString()} beams
                </span>
                {car.wheelbase !== undefined && <span>wheelbase {car.wheelbase.toFixed(2)} m</span>}
                {car.cogHeight !== undefined && <span>centre of gravity {Math.round(car.cogHeight * 100)} cm up</span>}
              </div>
              {Array.isArray(car.wheels) && car.wheels.length > 0 && (
                <div className={styles.stats} data-testid="game-live-wheels">
                  {car.wheels.map((w) => (
                    <span key={w.name}>
                      {w.name} {Math.round((w.load ?? 0) / 9.81)} kg
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </FieldGroup>
    </>
  );
}
