import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useUiStore } from '@renderer/app/stores/ui';
import { gameApi } from '@ingame/currentCar';
import { STOCK_TUNE, TUNE_SLIDERS, tuneNote, type Tune, type TuneFound } from '@shared/ingame/tune';
import { Button } from '@renderer/ui/components/Button';
import { FieldGroup } from '@renderer/ui/components/Field';
import { Slider } from '@renderer/ui/components/Slider';
import styles from './TestResultsPanel.module.css';

/** Springs, dampers, power and gravity of the car being driven, changed as it stands (or rolls). */
export function LiveTuning({ model }: { model: string | null }) {
  const [tune, setTune] = useState<Tune>(STOCK_TUNE);
  const [found, setFound] = useState<TuneFound | undefined>();
  const asked = useRef<ReturnType<typeof setTimeout> | null>(null);

  // What this car is already tuned to (the panel was closed, or the car is another one).
  useEffect(() => {
    let live = true;
    void gameApi()
      ?.tuned?.()
      .then((t) => {
        if (!live) return;
        setTune(t?.set ?? STOCK_TUNE);
        setFound(t?.found);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (asked.current) clearTimeout(asked.current);
    };
  }, [model]);

  const put = async (next: Tune) => {
    const g = gameApi();
    if (!g?.tune) return;
    setTune(next);
    try {
      await g.tune(next);
      // The car answers a moment later with what it found to tune.
      if (asked.current) clearTimeout(asked.current);
      asked.current = setTimeout(() => void g.tuned?.().then((t) => setFound(t?.found)).catch(() => undefined), 400);
    } catch (err) {
      useUiStore.getState().pushStatus(err instanceof Error ? err.message : String(err), 'danger', 8000);
    }
  };
  const note = tuneNote(found);
  const stock = TUNE_SLIDERS.every((s) => tune[s.id] === STOCK_TUNE[s.id]);

  return (
    <FieldGroup title="Tune it live">
      <p className={styles.hint}>Changes the car you’re in, right away. Your project stays as it is.</p>
      <div className={styles.tune} data-testid="live-tuning">
        {TUNE_SLIDERS.map((s) => (
          <div key={s.id} className={styles.tuneRow}>
            <span>{s.label}</span>
            <Slider
              aria-label={s.label}
              value={tune[s.id]}
              min={s.min}
              max={s.max}
              step={s.step}
              disabled={!model}
              format={s.format}
              onChange={(v) => setTune((t) => ({ ...t, [s.id]: v }))}
              onCommit={(v) => void put({ ...tune, [s.id]: v })}
            />
            <span className={styles.tuneValue}>{s.format(tune[s.id])}</span>
          </div>
        ))}
      </div>
      {note && <p className={styles.hint}>{note}</p>}
      <div className={styles.buttons}>
        <Button size="sm" icon={RotateCcw} disabled={!model || stock} onClick={() => void put(STOCK_TUNE)} data-testid="tune-reset">
          Back to stock
        </Button>
      </div>
    </FieldGroup>
  );
}
