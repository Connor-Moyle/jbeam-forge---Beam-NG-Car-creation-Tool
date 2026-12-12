import { useMemo } from 'react';
import { Keyboard, Trash2 } from 'lucide-react';
import { useProjectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { Button } from '@renderer/ui/components/Button';
import { CollapsibleSection } from '@renderer/ui/components/CollapsibleSection';
import { Field, FieldGroup } from '@renderer/ui/components/Field';
import { Input } from '@renderer/ui/components/Input';
import { NumberInput } from '@renderer/ui/components/NumberInput';
import { Select } from '@renderer/ui/components/Select';
import { Slider } from '@renderer/ui/components/Slider';
import { Toggle } from '@renderer/ui/components/Toggle';
import { HYDRO_INPUTS, HYDRO_PRESETS } from '@shared/hydros/schema';
import { hingeTravel } from '@shared/hydros/travel';
import { outputName } from '@shared/lua/templates';
import { keysForHydro, removeHydro, updateHydro } from './commands';
import styles from '@renderer/hinges/HingeSection.module.css';

/**
 * One hydraulic ram's settings, top to bottom in setting-up order: what drives it, how far and how
 * fast it moves, how strong it is.
 */
export function HydroSection({ id }: { id: string }) {
  const hydro = useProjectStore((s) => s.doc?.hydros?.find((h) => h.id === id));
  const scripts = useProjectStore((s) => s.doc?.scripts);
  const doc = useProjectStore((s) => s.doc);
  // The two end nodes, picked from the stable node list (a filter inside the selector is a new array every read: endless renders).
  const allNodes = useProjectStore((s) => s.doc?.nodes);
  const nodes = useMemo(() => (hydro && allNodes ? allNodes.filter((n) => n.id === hydro.id1 || n.id === hydro.id2) : undefined), [hydro, allNodes]);
  const pushStatus = useUiStore((s) => s.pushStatus);
  if (!hydro) return null;
  const set = (patch: Parameters<typeof updateHydro>[1], label?: string) => updateHydro(id, patch, label);
  const length = nodes && nodes.length === 2 ? Math.hypot(nodes[0]!.pos[0] - nodes[1]!.pos[0], nodes[0]!.pos[1] - nodes[1]!.pos[1], nodes[0]!.pos[2] - nodes[1]!.pos[2]) : 0;
  // Inputs: the game's own, and every script output (a key-driven ram follows its script's).
  const scriptInputs = (scripts ?? []).map((s) => ({ value: outputName(s.name, ''), label: `${s.label} (script)` }));
  const inputs = [...HYDRO_INPUTS, ...scriptInputs, ...(HYDRO_INPUTS.some((i) => i.value === hydro.input) || scriptInputs.some((i) => i.value === hydro.input) ? [] : [{ value: hydro.input, label: hydro.input }])];
  // A ram that works a hinge goes from shut to open, whatever the preset's own travel.
  const hinged = doc ? hingeTravel(doc, hydro) : null;
  const limits = (p: { inLimit: number; outLimit: number }) => hinged ?? { inLimit: p.inLimit, outLimit: p.outLimit };
  const preset = HYDRO_PRESETS.find((p) => p.spring === hydro.spring && p.inRate === hydro.inRate && limits(p).inLimit === hydro.inLimit && limits(p).outLimit === hydro.outLimit)?.id ?? 'custom';
  const mm = (share: number) => `${Math.round(length * share * 1000)} mm`;
  return (
    <FieldGroup title="Hydraulic ram">
      <Field label="Name">
        <Input value={hydro.label} onChange={(e) => set({ label: e.target.value || 'Ram' }, 'Rename hydraulic ram')} aria-label="Ram name" />
      </Field>
      <p className={styles.note}>
        Between nodes {hydro.id1} and {hydro.id2}, {mm(1)} long as built.{hinged ? ' Its travel is set to take the hinged part from shut to open.' : ''}
      </p>

      <Field label="Start from" hint="Rams from the game’s own vehicles: pick the closest, then fine-tune.">
        <Select
          value={preset}
          onChange={(pid) => {
            const p = HYDRO_PRESETS.find((x) => x.id === pid);
            if (p) set({ inRate: p.inRate, outRate: p.outRate, ...limits(p), spring: p.spring, damp: p.damp, strength: p.strength, ...(p.input ? { input: p.input } : {}) }, `Hydraulic ram: ${p.label}`);
          }}
          options={[...HYDRO_PRESETS.map((p) => ({ value: p.id, label: p.label })), { value: 'custom', label: 'Your own values' }]}
          aria-label="Ram preset"
          data-testid="hydro-preset"
        />
      </Field>

      <Field label="Driven by" hint="The game’s value it follows: −1 pulls it in to its shortest, 1 pushes it out to its longest, 0 holds it as built.">
        <Select value={hydro.input} onChange={(input) => set({ input }, 'Change what drives the ram')} options={inputs} aria-label="Driven by" data-testid="hydro-input" />
      </Field>
      <div className={styles.actions}>
        <Button
          size="sm"
          icon={Keyboard}
          onClick={() => {
            const sid = keysForHydro(id);
            pushStatus(sid ? 'Keys made: Ctrl+Page Up and Page Down move the ram a step, Ctrl+Home and End all the way (change them in the Scripts workspace).' : 'The keys script could not be added.', sid ? 'success' : 'warning', 9000);
          }}
          data-testid="hydro-keys"
        >
          Drive it with keys
        </Button>
        <Toggle checked={hydro.inputFactor < 0} onChange={(on) => set({ inputFactor: (on ? -1 : 1) * Math.abs(hydro.inputFactor) }, 'Reverse the ram')} label="Reversed" />
      </div>

      <Field label="Shortest" hint="How far in it goes, as a share of its built length.">
        <Slider value={hydro.inLimit} onChange={(inLimit) => set({ inLimit: Math.round(inLimit * 100) / 100 }, 'Change how far the ram retracts')} min={0.05} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}% (${mm(v)})`} aria-label="Shortest" data-testid="hydro-in-limit" />
      </Field>
      <Field label="Longest" hint="How far out it goes.">
        <Slider value={hydro.outLimit} onChange={(outLimit) => set({ outLimit: Math.round(outLimit * 100) / 100 }, 'Change how far the ram extends')} min={1} max={4} step={0.01} format={(v) => `${Math.round(v * 100)}% (${mm(v)})`} aria-label="Longest" data-testid="hydro-out-limit" />
      </Field>
      <div className={styles.row}>
        <Field label="Speed out" hint="Share of its length per second.">
          <NumberInput value={hydro.outRate} onChange={(outRate) => set({ outRate })} min={0.01} max={20} step={0.05} precision={2} unit="/s" />
        </Field>
        <Field label="Speed in">
          <NumberInput value={hydro.inRate} onChange={(inRate) => set({ inRate })} min={0.01} max={20} step={0.05} precision={2} unit="/s" />
        </Field>
      </div>

      <CollapsibleSection id="hydro-strength" title="Strength" defaultOpen={false}>
        <div className={styles.row}>
          <Field label="Stiffness">
            <NumberInput value={hydro.spring} onChange={(spring) => set({ spring })} min={1000} max={1e8} step={50000} precision={0} unit="N/m" />
          </Field>
          <Field label="Damping">
            <NumberInput value={hydro.damp} onChange={(damp) => set({ damp })} min={0} max={1e5} step={100} precision={0} />
          </Field>
        </div>
        <Field label="Breaks at" hint="The force that snaps it.">
          <NumberInput value={hydro.strength} onChange={(strength) => set({ strength })} min={1000} max={1e8} step={10000} precision={0} unit="N" />
        </Field>
      </CollapsibleSection>

      <div className={styles.actions}>
        <Button icon={Trash2} size="sm" variant="ghost" onClick={() => removeHydro(id)} data-testid="hydro-remove">
          Remove ram
        </Button>
      </div>
    </FieldGroup>
  );
}
