import { MovePartSwitch } from '@renderer/moving/MovePartSwitch';
import { useEffect } from 'react';
import { DoorOpen, FlipHorizontal2, Trash2, WandSparkles } from 'lucide-react';
import { useProjectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { useEditStore } from '@renderer/structure/editStore';
import { Button } from '@renderer/ui/components/Button';
import { CollapsibleSection } from '@renderer/ui/components/CollapsibleSection';
import { Field, FieldGroup } from '@renderer/ui/components/Field';
import { NumberInput } from '@renderer/ui/components/NumberInput';
import { Select } from '@renderer/ui/components/Select';
import { Slider } from '@renderer/ui/components/Slider';
import { Toggle } from '@renderer/ui/components/Toggle';
import { isLid } from '@shared/hinges/struts';
import { HINGE_DEFAULTS } from '@shared/hinges/schema';
import type { Part } from '@shared/project/schema';
import { HINGE_EDGES, HINGE_PRESETS, hingeEdge, turnAxis } from '@shared/hinges/geometry';
import { HINGE_STOP_DEFAULTS } from '@shared/proxy/beamValues';
import { addHinge, hingeAll, hingeFromSelection, hingeProblem, removeHinge, reguessHinge, setHingeEdge, unhingedParts, updateHinge, useHingeUi } from './commands';
import styles from './HingeSection.module.css';

/** The game's input actions that open things (what the player presses, and what handles trigger). */
const ACTIONS = ['door_FL', 'door_FR', 'door_RL', 'door_RR', 'door_L', 'door_R', 'hoodRelease', 'trunk', 'tailgate', 'fuelDoor'];

const fmtVec = (p: readonly number[]) => p.map((v) => v.toFixed(2)).join(', ');

/** Inspector section for parts that open: hinge line, how far it swings, latch, handles and strength. */
export function HingeSection({ part }: { part: Part }) {
  const hinge = useProjectStore((s) => s.doc?.hinges.find((h) => h.partId === part.id));
  const problem = useProjectStore((s) => (s.doc ? hingeProblem(s.doc, part.id) : null));
  const selected = useEditStore((s) => s.nodes);
  const swing = useHingeUi((s) => s.swing);
  const others = useProjectStore((s) => (s.doc ? unhingedParts(s.doc).ready.filter((id) => id !== part.id).length : 0));
  const edge = useProjectStore((s) => (hinge ? hingeEdge(hinge.axis, s.doc!.nodes.filter((n) => n.partId === part.id).map((n) => n.pos)) : null));
  const pushStatus = useUiStore((s) => s.pushStatus);

  // Show this part's hinge in the viewport while its section is open.
  useEffect(() => {
    useHingeUi.getState().show(part.id);
    return () => {
      if (useHingeUi.getState().partId === part.id) useHingeUi.getState().show(null);
    };
  }, [part.id]);

  if (!hinge) {
    return (
      <FieldGroup title="Hinge">
        <p className={styles.note}>{problem ?? 'Opens on a hinge with a latch, like the stock cars: it swings to a stop, latches shut, and handles or a key open it.'}</p>
        <div className={styles.actions}>
          <Button icon={DoorOpen} variant="primary" onClick={() => addHinge(part.id)} disabled={!!problem} data-testid="hinge-add">
            Add hinge
          </Button>
          {others > 0 && (
            <Button icon={WandSparkles} onClick={() => hingeAll()} data-testid="hinge-all">
              Hinge all {others + (problem ? 0 : 1)} opening parts
            </Button>
          )}
        </div>
      </FieldGroup>
    );
  }
  const set = (patch: Parameters<typeof updateHinge>[1], label?: string) => updateHinge(part.id, patch, label);
  const fromSelection = (what: 'axis' | 'latch' | 'handle') => {
    const err = hingeFromSelection(part.id, what, selected);
    if (err) pushStatus(err, 'warning');
  };
  return (
    <FieldGroup title="Hinge">
      <Field label="Swing preview" hint="Shows it opening in the viewport. Nothing is changed: it goes back when you're done.">
        <Slider value={swing} onChange={(v) => useHingeUi.getState().setSwing(v)} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * hinge.openAngle)}°`} aria-label="Swing preview" />
      </Field>
      <MovePartSwitch />
      <Field label="Opens to">
        <Slider value={hinge.openAngle} onChange={(openAngle) => set({ openAngle }, 'Change opening angle')} min={5} max={180} step={1} format={(v) => `${v}°`} aria-label="Opening angle" />
      </Field>
      <div className={styles.row}>
        <Field label="Hinges on" hint="Which edge of the part the hinge line runs along: a bonnet that opens from the front, a gull-wing door. The latch moves to the opposite edge.">
          <Select value={edge ?? 'custom'} onChange={(e) => e !== 'custom' && setHingeEdge(part.id, e)} options={[...HINGE_EDGES.map((e) => ({ value: e, label: `${e[0]!.toUpperCase()}${e.slice(1)} edge` })), ...(edge ? [] : [{ value: 'custom' as const, label: 'Two nodes (set below)' }])]} aria-label="Hinges on" data-testid="hinge-edge" />
        </Field>
        <Field label="Direction">
          <Button icon={FlipHorizontal2} onClick={() => set({ direction: hinge.direction === 1 ? -1 : 1 }, 'Flip swing direction')} data-testid="hinge-flip">
            Flip swing
          </Button>
        </Field>
      </div>
      <div className={styles.row}>
        <Field label="Opened by" hint="The game’s key for it; handles trigger the same.">
          <Select value={hinge.action} onChange={(action) => set({ action, coupler: undefined }, 'Change hinge action')} options={[...new Set([hinge.action, ...ACTIONS])].map((a) => ({ value: a, label: a }))} aria-label="Opened by" />
        </Field>
      </div>
      <CollapsibleSection id="hinge-line" title="Hinge line" defaultOpen={false}>
        <p className={styles.note}>The line the part turns about, from one hinge to the other (metres: X left, Y rear, Z up).</p>
        {([0, 1] as const).map((end) => (
          <div key={end} className={styles.xyz} data-testid={`hinge-end-${end}`}>
            <span className={styles.xyzLabel}>{end === 0 ? 'First hinge' : 'Second hinge'}</span>
            {(['X', 'Y', 'Z'] as const).map((axisName, k) => (
              <NumberInput
                key={axisName}
                aria-label={`${end === 0 ? 'First' : 'Second'} hinge ${axisName}`}
                value={hinge.axis[end][k]!}
                onChange={(v) => {
                  const axis = hinge.axis.map((p) => [...p]) as [[number, number, number], [number, number, number]];
                  axis[end][k] = v;
                  set({ axis }, 'Move hinge');
                }}
                step={0.005}
                precision={3}
                unit={axisName}
              />
            ))}
          </div>
        ))}
        <div className={styles.turnRow}>
          <span className={styles.xyzLabel}>Turn the line</span>
          {(
            [
              ['Lean', [0, 0, 1], 'Turn it about the vertical: the hinge leans in or out of the car'],
              ['Tilt', [1, 0, 0], 'Turn it about the left-right line: the hinge tilts forward or back'],
              ['Twist', [0, 1, 0], 'Turn it about the front-back line'],
            ] as const
          ).map(([label, around, hint]) => (
            <span key={label} className={styles.turn} title={hint}>
              {label}
              {[-5, -1, 1, 5].map((deg) => (
                <Button key={deg} size="sm" variant="ghost" onClick={() => set({ axis: turnAxis(hinge.axis, around, deg) }, `Turn hinge line ${deg}°`)} data-testid={`hinge-turn-${label.toLowerCase()}-${deg}`}>
                  {deg > 0 ? `+${deg}°` : `${deg}°`}
                </Button>
              ))}
            </span>
          ))}
        </div>
        <dl className={styles.points} data-testid="hinge-points">
          <dt>Latch</dt>
          <dd>{hinge.latch ? fmtVec(hinge.latch) : 'none (swings freely)'}</dd>
          <dt>Handles</dt>
          <dd>{hinge.handles.length ? hinge.handles.map((h) => `${h.inside ? 'inside' : 'outside'} ${fmtVec(h.pos)}`).join('; ') : 'none'}</dd>
        </dl>
        <p className={styles.note}>Or pick nodes in edit mode (Tab), then:</p>
        <div className={styles.actions}>
          <Button size="sm" onClick={() => fromSelection('axis')} disabled={selected.length !== 2}>
            Hinge line from 2 nodes
          </Button>
          <Button size="sm" onClick={() => fromSelection('latch')} disabled={selected.length !== 1}>
            Latch here
          </Button>
          <Button size="sm" onClick={() => fromSelection('handle')} disabled={selected.length !== 1}>
            Add handle here
          </Button>
          {hinge.latch && (
            <Button size="sm" variant="ghost" onClick={() => set({ latch: null }, 'Remove latch')}>
              No latch
            </Button>
          )}
          {hinge.handles.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => set({ handles: [] }, 'Remove handles')}>
              Clear handles
            </Button>
          )}
        </div>
      </CollapsibleSection>
      <div className={styles.row}>
        <Toggle checked={hinge.autoLatch} onChange={(autoLatch) => set({ autoLatch })} label="Latches when shut" />
        <Toggle checked={hinge.popOpen} onChange={(popOpen) => set({ popOpen })} label="Pops open when unlatched" />
        {isLid(hinge) && <Toggle checked={hinge.holdOpen ?? true} onChange={(holdOpen) => set({ holdOpen })} label="Gas struts hold it open" data-testid="hinge-hold-open" />}
      </div>
      {hinge.popOpen && (
        <Field label="Pop-open force" hint={`How hard it springs open when unlatched. Stock ${HINGE_STOP_DEFAULTS.popForce.toLocaleString()}.`}>
          <Slider value={hinge.popForce ?? HINGE_STOP_DEFAULTS.popForce} onChange={(popForce) => set({ popForce: Math.round(popForce) }, 'Change pop-open force')} min={0} max={150_000} step={1000} format={(v) => `${Math.round(v).toLocaleString()} N/m`} aria-label="Pop-open force" />
        </Field>
      )}
      <CollapsibleSection id="hinge-advanced" title="Strength" defaultOpen={false}>
        <Field label="Start from" hint="Values from the game’s own cars: pick the closest, then fine-tune below.">
          <Select
            value={HINGE_PRESETS.find((p) => p.stiffness === hinge.stiffness && p.strength === hinge.strength && p.latchStrength === hinge.latchStrength)?.id ?? 'custom'}
            onChange={(id) => {
              const p = HINGE_PRESETS.find((x) => x.id === id);
              if (p) set({ stiffness: p.stiffness, damping: p.damping, strength: p.strength, latchStrength: p.latchStrength, stopSpring: p.stopSpring, stopDamp: p.stopDamp, popForce: p.popForce }, `Hinge strength: ${p.label}`);
            }}
            options={[...HINGE_PRESETS.map((p) => ({ value: p.id, label: p.label })), { value: 'custom', label: 'Your own values' }]}
            aria-label="Hinge preset"
            data-testid="hinge-preset"
          />
        </Field>
        <div className={styles.row}>
          <Field label="Hinge spring" hint={`Stock ${HINGE_DEFAULTS.stiffness.toLocaleString()}`}>
            <NumberInput value={hinge.stiffness} onChange={(stiffness) => set({ stiffness })} min={1000} max={1e8} step={10000} precision={0} unit="N/m" />
          </Field>
          <Field label="Damping">
            <NumberInput value={hinge.damping} onChange={(damping) => set({ damping })} min={0} max={10000} step={10} precision={0} />
          </Field>
        </div>
        <div className={styles.row}>
          <Field label="Tears off at" hint="Hinge strength">
            <NumberInput value={hinge.strength} onChange={(strength) => set({ strength })} min={100} max={1e7} step={1000} precision={0} unit="N" />
          </Field>
          <Field label="Latch holds" hint="A harder hit pops it">
            <NumberInput value={hinge.latchStrength} onChange={(latchStrength) => set({ latchStrength })} min={100} max={1e7} step={1000} precision={0} unit="N" />
          </Field>
        </div>
        <div className={styles.row}>
          <Field label="Stop stiffness" hint={`How hard it stops at full open. Stock ${HINGE_STOP_DEFAULTS.stopSpring.toLocaleString()}.`}>
            <NumberInput value={hinge.stopSpring ?? HINGE_STOP_DEFAULTS.stopSpring} onChange={(stopSpring) => set({ stopSpring })} min={0} max={1e6} step={500} precision={0} unit="N/m" />
          </Field>
          <Field label="Stop damping" hint="Soaks up the swing at the stop: more is a softer, slower stop.">
            <NumberInput value={hinge.stopDamp ?? HINGE_STOP_DEFAULTS.stopDamp} onChange={(stopDamp) => set({ stopDamp })} min={0} max={1e5} step={100} precision={0} />
          </Field>
        </div>
      </CollapsibleSection>
      <div className={styles.actions}>
        <Button icon={WandSparkles} size="sm" onClick={() => reguessHinge(part.id)}>
          Guess again
        </Button>
        <Button icon={Trash2} size="sm" variant="ghost" onClick={() => removeHinge(part.id)} data-testid="hinge-remove">
          Remove hinge
        </Button>
      </div>
    </FieldGroup>
  );
}
