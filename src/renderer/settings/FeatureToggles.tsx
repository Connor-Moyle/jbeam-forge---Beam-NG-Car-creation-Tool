import { FEATURES, FEATURE_PRESETS, featurePresetOf, type FeatureId } from '@shared/appFeatures';
import { Button } from '@renderer/ui/components/Button';
import { Field } from '@renderer/ui/components/Field';
import { Toggle } from '@renderer/ui/components/Toggle';
import styles from './SettingsModal.module.css';

/**
 * Settings → Features: switch parts of the app off. A switched-off part's workspace tabs, Properties
 * tabs and toolbar buttons are hidden; nothing in the project is lost, and switching it back on
 * brings it all back.
 */
export function FeatureToggles({ hidden, onChange }: { hidden: readonly FeatureId[]; onChange: (hidden: FeatureId[]) => void }) {
  const preset = featurePresetOf(hidden);
  return (
    <>
      <Field label="Show" hint="One click sets of tools. JBeam only turns JBeam Forge into a standalone jbeam tool: bring in your model, generate and edit the jbeam, test it, export the jbeam alone (Export → JBeam only), and finish the rest in Blender.">
        <div className={styles.presetRow}>
          {FEATURE_PRESETS.map((p) => (
            <Button key={p.id} size="sm" variant={preset === p.id ? 'primary' : 'default'} title={p.hint} aria-pressed={preset === p.id} onClick={() => onChange([...p.hidden])} data-testid={`features-preset-${p.id}`}>
              {p.label}
            </Button>
          ))}
        </div>
      </Field>
      <p className={styles.hint}>Parts, the JBeam workspace, the Inspector, the 3D view and Export are always there. Switching a tool off hides it; your work in it stays in the project and still goes into the export.</p>
      {FEATURES.map((f) => (
        <div key={f.id} data-testid={`feature-${f.id}`}>
          <Toggle checked={!hidden.includes(f.id)} onChange={(on) => onChange(on ? hidden.filter((h) => h !== f.id) : [...hidden, f.id])} label={`${f.label}: ${f.hint}`} />
        </div>
      ))}
    </>
  );
}
