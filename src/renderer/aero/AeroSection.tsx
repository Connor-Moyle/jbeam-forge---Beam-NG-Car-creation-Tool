import { Wind } from 'lucide-react';
import { projectStore, useProjectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { updateProxySettings } from '@renderer/structure/generate';
import { Button } from '@renderer/ui/components/Button';
import { CollapsibleSection } from '@renderer/ui/components/CollapsibleSection';
import { Field } from '@renderer/ui/components/Field';
import { NumberInput } from '@renderer/ui/components/NumberInput';
import { Select } from '@renderer/ui/components/Select';
import { AERO_PRESETS, AUTO_AERO, partAero, type AeroMode } from '@shared/aero/aero';
import type { Part } from '@shared/project/schema';

const MODE_LABELS: Record<AeroMode, string> = { auto: 'Automatic (from the part type)', custom: 'Custom', none: 'None (no aero values)' };
const DEFAULT_CUSTOM = { lift: 0, stall: 0.3, drag: 10 };

/**
 * Inspector: how a part catches air. Automatic gives wings, spoilers, splitters, lips and diffusers
 * the game's usual values; Custom sets downforce, drag and stall by hand (or from a preset); None
 * writes nothing. The Aero view in the 3D view colours the triangles that do the work.
 */
export function AeroSection({ part }: { part: Part }) {
  const settings = useProjectStore((s) => s.doc?.proxy.parts[part.id]);
  const dragScale = useProjectStore((s) => s.doc?.proxy.dragScale) ?? 1;
  const aeroView = useUiStore((s) => s.view.aero);
  const toggleView = useUiStore((s) => s.toggleView);
  const mode: AeroMode = settings?.aero?.mode ?? 'auto';
  const fromGame = useProjectStore((s) => { const own = s.doc?.nodes.filter((n) => n.partId === part.id); return !!own?.length && own.every((n) => n.asInGame); });
  const values = partAero(part.taxonomyId, settings, fromGame);
  const custom = settings?.aero?.mode === 'custom' ? settings.aero : null;
  const set = (patch: Partial<{ mode: AeroMode; lift: number; stall: number; drag: number }>) => {
    const base = settings?.aero ?? { mode: 'auto' as AeroMode, ...(values ?? DEFAULT_CUSTOM) };
    updateProxySettings(part.id, { aero: { ...base, ...patch } });
  };
  const summary = values ? `lift ${values.lift} · drag ${values.drag}` : fromGame && mode === 'auto' ? 'as in the game' : 'default drag';

  return (
    <CollapsibleSection
      id="inspector-aero"
      title="Aerodynamics"
      defaultOpen={!!AUTO_AERO[part.taxonomyId]}
      actions={<span data-testid="aero-summary">{summary}</span>}
    >
      <Field label="Air" hint={mode === 'auto' && fromGame ? 'This part keeps the lift and drag it has in the game. Pick Custom to set your own.' : mode === 'auto' && !AUTO_AERO[part.taxonomyId] ? 'This part type pushes air like any panel (the game’s default drag). Pick Custom to make it a wing.' : undefined}>
        <Select<AeroMode>
          value={mode}
          onChange={(m) => set(m === 'custom' ? { mode: m, ...(values ?? AUTO_AERO[part.taxonomyId] ?? DEFAULT_CUSTOM) } : { mode: m })}
          options={(['auto', 'custom', 'none'] as const).map((m) => ({ value: m, label: MODE_LABELS[m] }))}
          data-testid="aero-mode"
        />
      </Field>
      {custom && (
        <>
          <Field label="Preset">
            <Select<string>
              value={undefined}
              placeholder="Pick a preset…"
              onChange={(id) => {
                const p = AERO_PRESETS.find((x) => x.id === id);
                if (p) set({ ...p.values });
              }}
              options={AERO_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              data-testid="aero-preset"
            />
          </Field>
          <Field label="Downforce (liftCoef)" hint="On faces looking up. A road wing is about 70, a race wing 90.">
            <NumberInput value={custom.lift} onChange={(lift) => set({ lift })} min={-200} max={500} step={5} precision={0} aria-label="Downforce" />
          </Field>
          <Field label="Drag (dragCoef)" hint="How hard it pushes against the air. Smooth panels 5–10, wings 40–55.">
            <NumberInput value={custom.drag} onChange={(drag) => set({ drag })} min={0} max={500} step={1} precision={0} aria-label="Drag" />
          </Field>
          <Field label="Stall angle" hint="Where the air lets go of the wing (the game’s stallAngle, about 0.2–0.3).">
            <NumberInput value={custom.stall} onChange={(stall) => set({ stall })} min={0.05} max={1.5} step={0.01} precision={2} aria-label="Stall angle" />
          </Field>
        </>
      )}
      <Field label="Whole car's drag" hint="Times the drag of every panel and wheel (the game's scaledragCoef). The game's cars run from 0.84 to 1.3; lower is faster.">
        <NumberInput
          value={dragScale}
          onChange={(v) => projectStore.getState().execute({ label: 'Change the car’s drag', apply: (d) => void (v === 1 ? delete d.proxy.dragScale : (d.proxy.dragScale = v)) })}
          min={0.05}
          max={10}
          step={0.05}
          precision={2}
          aria-label="Whole car's drag"
          data-testid="drag-scale"
        />
      </Field>
      <Button size="sm" variant="ghost" icon={Wind} onClick={() => toggleView('aero')} data-testid="aero-view">
        {aeroView ? 'Hide aero view' : 'Show aero view'}
      </Button>
    </CollapsibleSection>
  );
}
