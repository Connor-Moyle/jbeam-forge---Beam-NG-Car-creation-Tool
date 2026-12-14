import { useMemo, useState } from 'react';
import { Copy, Cpu, Link2, Plus, Trash2, X } from 'lucide-react';
import { useProjectStore } from '@renderer/app/stores/project';
import { useEditStore } from '@renderer/structure/editStore';
import { isJbeamObject, parseJbeam, type JbeamValue } from '@shared/jbeam/parse';
import { looseJsonProblem } from '@shared/export/carFiles';
import { checkLua } from '@shared/lua/check';
import { aboutSection, newRow, plain, settingsFor, tableSettings } from '@shared/systems/catalogue';
import { couplersOf, type CouplerKind } from '@shared/systems/couplers';
import { isNodeColumn, isTable, rowsOf, tableOf, textOf, type Row } from '@shared/systems/sections';
import { SECTION_NAME, type System } from '@shared/systems/schema';
import { Button } from '@renderer/ui/components/Button';
import { Callout } from '@renderer/ui/components/Callout';
import { CollapsibleSection } from '@renderer/ui/components/CollapsibleSection';
import { EmptyState } from '@renderer/ui/components/EmptyState';
import { Field, FieldGroup } from '@renderer/ui/components/Field';
import { IconButton } from '@renderer/ui/components/IconButton';
import { Input } from '@renderer/ui/components/Input';
import { NumberInput } from '@renderer/ui/components/NumberInput';
import { Select } from '@renderer/ui/components/Select';
import { Textarea } from '@renderer/ui/components/Textarea';
import { Toggle } from '@renderer/ui/components/Toggle';
import jb from '@renderer/jbeam/Jbeam.module.css';
import { carSections, deleteCoupler, duplicateSystem, editCoupler, removeSystem, saveCarFile, updateSystem } from './commands';
import { SettingsList, ValueField } from './ValueField';
import styles from './Systems.module.css';

/** The Systems workspace's right-hand side: one coupler, or one system's tables and settings. */

const KINDS: { value: CouplerKind; label: string }[] = [
  { value: 'locked', label: 'Locked (holds until it breaks)' },
  { value: 'welded', label: 'Welded (only breaking lets it go)' },
  { value: 'free', label: 'Free (the coupler key couples and lets go)' },
];

export function CouplerEditor({ node }: { node: string }) {
  const doc = useProjectStore((s) => s.doc);
  const editNodes = useEditStore((s) => s.nodes);
  const c = useMemo(() => (doc ? couplersOf(doc).find((x) => x.node === node) : undefined), [doc, node]);
  if (!c || !doc) return <EmptyState icon={Link2} message="This coupler is gone. Pick another on the left." />;
  const set = (patch: Parameters<typeof editCoupler>[1]) => editCoupler(node, patch);
  const at = new Map(doc.nodes.map((n) => [n.id, n.pos]));
  const here = at.get(node)!;
  const apart = Math.max(
    0,
    ...c.holds.map((h) => {
      const p = at.get(h)!;
      return Math.hypot(p[0] - here[0], p[1] - here[1], p[2] - here[2]);
    }),
  );
  const others = editNodes.filter((id) => id !== node);
  return (
    <FieldGroup title="Coupler">
      <p className={jb.sub}>{c.holds.length ? `${node} grabs ${c.holds.join(', ')}${apart > 0.001 ? `, ${Math.round(apart * 1000)} mm apart as built` : ''}.` : `${node} grabs a node tagged ${c.tag} on another vehicle.`}</p>
      {apart > 0.05 && (
        <Callout tone="warning" data-testid="coupler-apart">
          The game draws coupled nodes together into one spot: {Math.round(apart * 1000)} mm is far, so they may never lock, or bend what’s between them. Use two nodes that sit in the same place, or set Locks within to more than that distance to pull them together.
        </Callout>
      )}
      <Field label="Tag" hint="The name both sides share. To tow the game’s trailers, use the tag they have.">
        <Input key={c.tag} defaultValue={c.tag} onBlur={(e) => e.target.value.trim() && set({ tag: e.target.value.trim().slice(0, 80) })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} mono aria-label="Coupler tag" data-testid="coupler-tag" />
      </Field>
      <Field label="Holds" hint="Pick nodes in the 3D view to change what it holds.">
        <div className={jb.buttons}>
          {c.holds.map((h) => (
            <Button key={h} size="sm" icon={X} onClick={() => set({ holds: c.holds.filter((x) => x !== h) })} title={`Let go of ${h}`}>
              {h}
            </Button>
          ))}
          <Button size="sm" variant="ghost" icon={Plus} disabled={!others.length} onClick={() => set({ holds: [...new Set([...c.holds, ...others])] })} data-testid="coupler-hold">
            {others.length ? `Hold ${others.slice(0, 4).join(', ')}` : 'Pick a node to hold'}
          </Button>
        </div>
      </Field>
      <Field label="Kind">
        <Select value={c.kind} onChange={(kind) => set({ kind })} options={KINDS} aria-label="Coupler kind" data-testid="coupler-kind" />
      </Field>
      <Toggle checked={c.strength !== null} onChange={(on) => set({ strength: on ? 290_000 : null })} label="Can break" />
      {c.strength !== null && (
        <Field label="Breaks at">
          <NumberInput value={c.strength} onChange={(strength) => set({ strength })} min={0} max={1e9} step={1000} precision={0} unit="N" aria-label="Breaks at" />
        </Field>
      )}
      <Toggle checked={c.startRadius !== null} onChange={(on) => set({ startRadius: on ? Math.max(0.1, Math.ceil(apart * 110) / 100) : null })} label="Coupled from the start" />
      {c.startRadius !== null && (
        <Field label="Reach at the start" hint="Nodes further apart than this stay apart when the car spawns.">
          <NumberInput value={c.startRadius} onChange={(startRadius) => set({ startRadius })} min={0} max={5} step={0.01} precision={3} unit="m" aria-label="Reach at the start" />
        </Field>
      )}
      {c.startRadius !== null && apart > c.startRadius && <p className={styles.problem}>What it holds is {Math.round(apart * 1000)} mm away: too far to couple at the start.</p>}
      <div className={jb.row2}>
        <Field label="Reach">
          <NumberInput value={c.radius} onChange={(radius) => set({ radius })} min={0} max={5} step={0.01} precision={3} unit="m" aria-label="Reach" />
        </Field>
        <Field label="Locks within">
          <NumberInput value={c.lockRadius} onChange={(lockRadius) => set({ lockRadius })} min={0} max={1} step={0.005} precision={3} unit="m" aria-label="Locks within" />
        </Field>
        <Field label="Pulls in at">
          <NumberInput value={c.latchSpeed} onChange={(latchSpeed) => set({ latchSpeed })} min={0} max={10} step={0.05} precision={2} unit="m/s" aria-label="Pulls in at" />
        </Field>
        <Field label="Break group">
          <Input key={c.breakGroup} defaultValue={c.breakGroup} onBlur={(e) => e.target.value.trim() !== c.breakGroup && set({ breakGroup: e.target.value.trim() })} mono aria-label="Break group" />
        </Field>
      </div>
      <div className={jb.buttons}>
        <Button icon={Trash2} size="sm" variant="ghost" onClick={() => deleteCoupler(node)} data-testid="coupler-remove">
          Remove coupler
        </Button>
      </div>
    </FieldGroup>
  );
}

export function SystemEditor({ id }: { id: string }) {
  const doc = useProjectStore((s) => s.doc);
  const system = doc?.systems?.find((s) => s.id === id);
  const [section, setSection] = useState('');
  const [text, setText] = useState(false);
  const car = useMemo(() => (doc ? carSections(doc) : []), [doc]);
  if (!doc || !system) return <EmptyState icon={Cpu} message="This system is gone. Pick another on the left." />;
  const put = (name: string, v: JbeamValue) => updateSystem(id, { sections: { ...system.sections, [name]: v } }, `Change ${name}`);
  const without = (name: string) => updateSystem(id, { sections: Object.fromEntries(Object.entries(system.sections).filter(([k]) => k !== name)) }, `Remove ${name}`);
  const bad = section !== '' && (!SECTION_NAME.test(section) || section in system.sections);
  return (
    <>
      <FieldGroup title="System">
        <Field label="Name">
          <Input key={system.label} defaultValue={system.label} onBlur={(e) => e.target.value.trim() && updateSystem(id, { label: e.target.value.trim().slice(0, 80) }, 'Rename system')} aria-label="System name" data-testid="system-name" />
        </Field>
        <Field label="Written into" hint="The part whose file carries it: it comes off the car with that part.">
          <Select value={system.partId} onChange={(partId) => updateSystem(id, { partId }, 'Move system')} options={doc.parts.map((p) => ({ value: p.id, label: p.displayName }))} aria-label="Part" />
        </Field>
        <div className={jb.buttons}>
          <Toggle checked={!system.off} onChange={(on) => updateSystem(id, { off: !on }, on ? 'Switch system on' : 'Switch system off')} label="In the car" />
          <Toggle checked={text} onChange={setText} label="As jbeam text" />
          <Button size="sm" variant="ghost" icon={Copy} onClick={() => duplicateSystem(id)}>
            Copy
          </Button>
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => removeSystem(id)} data-testid="system-remove">
            Remove
          </Button>
        </div>
      </FieldGroup>
      {text ? (
        <TextEditor key={JSON.stringify(system.sections)} system={system} />
      ) : (
        <>
          {Object.entries(system.sections).map(([name, v]) => (
            <CollapsibleSection key={name} id={`system-section-${isTable(v) ? name : 'values'}`} title={name} defaultOpen>
              {aboutSection(name) && <p className={jb.sub}>{aboutSection(name)}</p>}
              {isTable(v) ? (
                <TableEditor name={name} section={v} onChange={(x) => put(name, x)} />
              ) : isJbeamObject(v) ? (
                <SettingsList values={v} known={settingsFor(name, car)} testid={`system-${name}`} onChange={(x) => put(name, x)} />
              ) : (
                <ValueField value={v} label={name} onChange={(x) => put(name, x)} />
              )}
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => without(name)}>
                Remove section {name}
              </Button>
            </CollapsibleSection>
          ))}
          <span className={styles.value}>
            <Input value={section} onChange={(e) => setSection(e.target.value.trim())} placeholder="Another section, by name" invalid={bad} mono aria-label="Section name" />
            <IconButton
              size="sm"
              icon={Plus}
              label="Add the section"
              disabled={!section || bad}
              onClick={() => {
                put(section, {});
                setSection('');
              }}
            />
          </span>
        </>
      )}
    </>
  );
}

/** A table, a card per row: its columns, then what else the row says. */
function TableEditor({ name, section, onChange }: { name: string; section: JbeamValue[]; onChange: (v: JbeamValue[]) => void }) {
  const nodes = useEditStore((s) => s.nodes);
  const [shown, setShown] = useState(20);
  const { header, rows } = useMemo(() => rowsOf(section), [section]);
  const set = (next: Row[]) => onChange(tableOf(header, next));
  const at = (i: number, r: Row) => set(rows.map((x, j) => (j === i ? r : x)));
  // Picked nodes go to the node columns in turn: the first to the first, the second to the second.
  const nodeColumns = header.filter(isNodeColumn);
  const picked = (c: string, v: JbeamValue | undefined) => (!isNodeColumn(c) || !nodes.length ? undefined : Array.isArray(v) ? nodes : [nodes[nodeColumns.indexOf(c)] ?? nodes[0]!]);
  return (
    <div className={styles.rows} data-testid={`system-table-${name}`}>
      {rows.slice(0, shown).map((r, i) => {
        const known = tableSettings(name, r);
        return (
          <div key={i} className={styles.card}>
            <div className={styles.cardHead}>
              <span className={jb.propLabel}>{textOf(r.values.name) || textOf(r.values.id) || textOf(r.values.fileName) || `Row ${i + 1}`}</span>
              <IconButton size="sm" icon={Copy} label={`Copy row ${i + 1}`} onClick={() => set([...rows.slice(0, i + 1), structuredClone(r), ...rows.slice(i + 1)])} />
              <IconButton size="sm" icon={Trash2} label={`Remove row ${i + 1}`} onClick={() => set(rows.filter((_, j) => j !== i))} />
            </div>
            {header.map((c) => (
              <div key={c} className={jb.propRow}>
                <span className={jb.propLabel}>
                  {plain(c)}
                  <code className={jb.propKey}>{c}</code>
                </span>
                <ValueField value={r.values[c]} known={known.cells[c.replace(/[^A-Za-z0-9_]/g, '')]} label={plain(c)} nodes={picked(c, r.values[c])} onChange={(v) => at(i, { ...r, values: { ...r.values, [c]: v } })} />
              </div>
            ))}
            <SettingsList values={r.options} known={known.options} onChange={(options) => at(i, { ...r, options })} />
          </div>
        );
      })}
      {rows.length > shown && (
        <Button size="sm" variant="ghost" onClick={() => setShown(shown + 40)}>
          Show more ({rows.length - shown} left)
        </Button>
      )}
      <Button size="sm" icon={Plus} onClick={() => set([...rows, newRow(name, header, nodes)])} data-testid={`system-add-row-${name}`}>
        Add a row
      </Button>
    </div>
  );
}

/** One of the car's own files, as text. */
export function CarFileEditor({ path }: { path: string }) {
  const file = useProjectStore((s) => s.doc?.carFiles?.find((f) => f.path === path));
  const [draft, setDraft] = useState(file?.text ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  if (!file) return <EmptyState icon={Cpu} message="That file isn’t in this car any more." />;
  const save = () => {
    const wrong = path.endsWith('.lua') ? checkLua(draft).diagnostics.find((d) => d.severity === 'error') : null;
    const text = wrong ? `Line ${wrong.line}: ${wrong.message}` : path.endsWith('.json') ? looseJsonProblem(draft) : null;
    setProblem(text);
    if (!text) saveCarFile(path, draft);
  };
  return (
    <div className={styles.raw} data-testid="car-file">
      <p className={styles.group}>{path}</p>
      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={30} spellCheck={false} className={styles.code} aria-label={path} data-testid="car-file-text" />
      {problem && <p className={styles.problem}>{problem}</p>}
      <Button size="sm" disabled={draft === file.text} onClick={save} data-testid="car-file-save">
        Use this text
      </Button>
    </div>
  );
}

function TextEditor({ system }: { system: System }) {
  const [draft, setDraft] = useState(() => JSON.stringify(system.sections, null, 2));
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    try {
      const v = parseJbeam(draft).value;
      if (!isJbeamObject(v)) throw new Error('It has to be sections by name: {"section": …}');
      const wrong = Object.keys(v).find((k) => !SECTION_NAME.test(k));
      if (wrong !== undefined) throw new Error(`"${wrong}" can’t be a section’s name.`);
      setProblem(null);
      updateSystem(system.id, { sections: v }, 'Change jbeam text');
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'This isn’t jbeam.');
    }
  };
  return (
    <div className={styles.raw}>
      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={24} spellCheck={false} className={styles.code} aria-label="System as jbeam" data-testid="system-text" />
      {problem && <p className={styles.problem}>{problem}</p>}
      <Button size="sm" onClick={save} data-testid="system-text-save">
        Use this text
      </Button>
    </div>
  );
}
