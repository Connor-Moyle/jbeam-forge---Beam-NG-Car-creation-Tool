import { useEffect } from 'react';
import { Gamepad2, RefreshCw, Unplug } from 'lucide-react';
import { applyToCar, followProject, lookForCar, useLiveCar } from '@ingame/liveCar';
import { linkGame, unlinkGame, useLiveLink } from '@ingame/liveLink';
import { LIVE_LEVELS } from '@shared/ingame/live';
import { useProjectStore } from '@renderer/app/stores/project';
import { Callout } from '@renderer/ui/components/Callout';
import { Button } from '@renderer/ui/components/Button';
import { Field, FieldGroup } from '@renderer/ui/components/Field';
import { Select } from '@renderer/ui/components/Select';
import { Toggle } from '@renderer/ui/components/Toggle';
import { GameTestGroups } from './GameTests';
import styles from './TestResultsPanel.module.css';

/** Start the game on the chosen map with this car in it. */
export async function testLive(): Promise<void> {
  if (await linkGame()) await applyToCar();
}

/** On the desktop: the car being worked on, in the running game beside it. */
export function LiveGame() {
  const link = useLiveLink();
  const car = useLiveCar();
  const doc = useProjectStore((s) => s.doc);
  const hasStructure = (doc?.nodes.length ?? 0) > 0;
  const ready = link.on && link.connected && !link.waiting;
  const stale = !!doc && doc !== car.applied;

  useEffect(() => {
    if (!ready) return;
    const asking = setInterval(() => void lookForCar(), 1500);
    const off = followProject();
    return () => {
      clearInterval(asking);
      off();
    };
  }, [ready]);

  return (
    <>
      <FieldGroup title="In the real game">
        <p className={styles.hint} data-testid="live-status">
          {!hasStructure
            ? 'Generate a structure first, then test it here in BeamNG.drive itself.'
            : link.waiting
              ? link.waiting
              : ready
                ? car.busy
                  ? 'Putting the car in the game…'
                  : car.here
                    ? stale
                      ? 'You’ve changed the car since it was put in the game.'
                      : 'The car in the game is as you have it here.'
                    : 'Linked. Your car isn’t the one in the game right now.'
                : link.on
                  ? 'The game isn’t answering: it may be loading or paused.'
                  : 'Starts BeamNG.drive on a flat map with this car, then keeps the two together: change it here, try it there.'}
        </p>
        {ready && car.clashes.length > 0 && (
          <Callout tone="danger" data-testid="live-clashes">
            Another mod has a car of the same name: {car.clashes.join(', ')}. The game mixes them, so your changes may not show. Turn it off in the game’s Mods menu, or rename your car in Mod settings.
          </Callout>
        )}
        <Field label="Map">
          <Select aria-label="Map" value={link.map} options={LIVE_LEVELS.map((l) => ({ value: l.value, label: l.label }))} onChange={(v) => link.setMap(v)} disabled={!!link.waiting} />
        </Field>
        <div className={styles.buttons}>
          {!link.on || (ready && link.level !== link.map) ? (
            <Button size="sm" variant="primary" icon={Gamepad2} disabled={!hasStructure} onClick={() => void testLive()} data-testid="live-launch">
              {link.on ? 'Go to this map' : 'Test it in the game'}
            </Button>
          ) : (
            <Button size="sm" variant={stale || !car.here ? 'primary' : undefined} icon={RefreshCw} disabled={!ready || car.busy || (car.here && !stale)} onClick={() => void applyToCar()} data-testid="live-apply">
              {car.busy ? 'Updating…' : car.here ? (stale ? 'Apply' : 'Up to date') : 'Put it in the game'}
            </Button>
          )}
          {link.on && (
            <Button size="sm" variant="ghost" icon={Unplug} onClick={() => void unlinkGame()} title="The game keeps running" data-testid="live-stop">
              {link.waiting ? 'Cancel' : 'Unlink'}
            </Button>
          )}
        </div>
        {ready && <Toggle label="Update as I change" checked={car.auto} onChange={car.setAuto} />}
      </FieldGroup>
      {ready && <GameTestGroups />}
    </>
  );
}
