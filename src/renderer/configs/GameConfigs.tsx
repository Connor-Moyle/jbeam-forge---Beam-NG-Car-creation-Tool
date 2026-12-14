import { useEffect, useMemo, useState } from 'react';
import { CarFront, Eye, EyeOff } from 'lucide-react';
import { isInGame, gameConfigs, openGameConfigInGame } from '@ingame/currentCar';
import { useDialogStore } from '@renderer/app/stores/dialogs';
import { useProjectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { openGameConfig } from '@renderer/extensions/host';
import { Button } from '@renderer/ui/components/Button';
import { FieldGroup } from '@renderer/ui/components/Field';
import { Select } from '@renderer/ui/components/Select';
import { referenceConfig, referenceConfigs } from '@shared/gameCars/reference';
import { useConfigUi } from './commands';
import styles from './ConfigsPanel.module.css';

const ALL = '__all__';

/** The configurations a car from the game came with: look at one with the other parts hidden, and open it to change. */
export function GameConfigs() {
  return isInGame() ? <InGameConfigs /> : <ReferenceConfigList />;
}

function ReferenceConfigList() {
  const reference = useProjectStore((s) => s.doc?.reference ?? null);
  const shown = useConfigUi((s) => s.shown);
  const car = useMemo(() => referenceConfigs(reference), [reference]);
  const open = reference?.config ?? null;
  const file = shown === undefined ? open : shown;
  const config = useMemo(() => referenceConfig(reference, file), [reference, file]);
  const [busy, setBusy] = useState(false);
  if (!reference || !car?.configs.length) return null;
  const nameOf = (f: string | null) => car.configs.find((c) => c.file === f)?.name ?? 'Every part';
  const change = async () => {
    if (!file) return;
    const yes = await useDialogStore.getState().askConfirm(`Open ${nameOf(file)}?`, 'The project’s parts and structure become this configuration’s. What both have keeps your changes; what only the one that’s open now has goes. Undo takes it back.', 'Open it', 'primary');
    if (!yes) return;
    useDialogStore.getState().setConfigsOpen(false);
    setBusy(true);
    try {
      if (await openGameConfig(file)) useConfigUi.getState().show(undefined);
      else useUiStore.getState().pushStatus('The game car importer didn’t start: see Settings → Extensions.', 'warning', 8000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <FieldGroup title={`${reference.carId}’s own configurations (${car.configs.length})`}>
      <div className={styles.head} data-testid="game-configs">
        <Select
          value={file ?? ALL}
          onChange={(v) => useConfigUi.getState().show(v === ALL ? null : v)}
          options={[{ value: ALL, label: 'Every part' }, ...car.configs.map((c) => ({ value: c.file, label: c.file === open ? `${c.name} (open)` : c.name }))]}
          aria-label="The car’s own configuration"
          className={styles.select}
        />
        <Button icon={file ? Eye : EyeOff} size="sm" variant="ghost" onClick={() => useConfigUi.getState().show(file ? null : undefined)} data-testid="game-config-all">
          {file ? 'Show every part' : 'Hide the rest'}
        </Button>
        {file && file !== open && (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void change()} data-testid="game-config-open">
            Edit this one
          </Button>
        )}
      </div>
      <p className={styles.note}>{config ? `${config.parts.length} parts on the car; the others are hidden.${file === open ? '' : ' Edit this one to change its parts.'}` : 'Every part the car can have, all in one place.'}</p>
    </FieldGroup>
  );
}

function InGameConfigs() {
  const [car, setCar] = useState<Awaited<ReturnType<typeof gameConfigs>>>(null);
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void gameConfigs().then((c) => {
      if (on) setCar(c);
    });
    return () => {
      on = false;
    };
  }, []);
  if (!car?.configs.length) return null;
  const picked = file ?? car.current ?? car.configs[0]!.file;
  return (
    <FieldGroup title={`${car.name} in the game (${car.configs.length})`}>
      <div className={styles.head} data-testid="game-configs">
        <Select value={picked} onChange={setFile} options={car.configs.map((c) => ({ value: c.file, label: c.name }))} aria-label="The car’s own configuration" className={styles.select} />
        <Button icon={CarFront} size="sm" variant="primary" onClick={() => {
            useDialogStore.getState().setConfigsOpen(false);
            void openGameConfigInGame(car.model, picked);
          }} data-testid="game-config-open">
          Open this one
        </Button>
      </div>
      <p className={styles.note}>Puts that configuration on the map and opens it here as a new project, with only its parts.</p>
    </FieldGroup>
  );
}
