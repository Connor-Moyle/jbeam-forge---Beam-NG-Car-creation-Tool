import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '@shared/jbeam/parse';
import { plain, startValue, type Setting, type Settings } from '@shared/systems/catalogue';
import { JBEAM_KEY } from '@shared/project/schema';
import { Button } from '@renderer/ui/components/Button';
import { IconButton } from '@renderer/ui/components/IconButton';
import { Input } from '@renderer/ui/components/Input';
import { Select } from '@renderer/ui/components/Select';
import { Textarea } from '@renderer/ui/components/Textarea';
import { cx } from '@renderer/ui/cx';
import jb from '@renderer/jbeam/Jbeam.module.css';
import { textOf } from '@shared/systems/sections';
import { isGrid, readValue } from '@shared/systems/readValue';
import styles from './Systems.module.css';

const OTHER = '__other__';

interface ValueProps {
  value: JbeamValue | undefined;
  known?: Setting | undefined;
  label: string;
  /** Nodes picked in the 3D view: a button puts them in. */
  nodes?: readonly string[] | undefined;
  onChange: (v: JbeamValue) => void;
}

/** One value of a section, by what it is: a choice, a switch, a number or text, a grid of numbers, or the jbeam itself. */
export function ValueField({ value, known, label, nodes, onChange }: ValueProps) {
  const [typing, setTyping] = useState(false);
  if (typeof value === 'boolean' || (value === undefined && known?.type === 'boolean')) {
    return (
      <Select
        value={value === undefined ? undefined : String(value)}
        onChange={(v) => onChange(v === 'true')}
        options={[
          { value: 'true', label: 'Yes' },
          { value: 'false', label: 'No' },
        ]}
        aria-label={label}
      />
    );
  }
  const choices = known?.choices?.filter(Boolean) ?? [];
  if (choices.length > 1 && !typing && (value === undefined || value === '' || (typeof value === 'string' && choices.includes(value)))) {
    return <Select value={typeof value === 'string' && value ? value : undefined} onChange={(v) => (v === OTHER ? setTyping(true) : onChange(v))} options={[...choices.map((c) => ({ value: c, label: c })), { value: OTHER, label: 'Something else…' }]} aria-label={label} />;
  }
  if (isGrid(value)) return <Grid value={value} label={label} onChange={onChange} />;
  if (Array.isArray(value) || isJbeamObject(value ?? null)) return <Raw key={JSON.stringify(value)} value={value!} label={label} nodes={nodes} onChange={onChange} />;
  return (
    <span className={styles.value}>
      <Text
        key={textOf(value)}
        value={textOf(value)}
        placeholder={known?.typical !== undefined ? `usually ${known.typical}` : ''}
        label={label}
        onCommit={(raw) => {
          const v = readValue(raw, value, known);
          if (v !== undefined) onChange(v);
          return v !== undefined;
        }}
      />
      {nodes && nodes.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => onChange(nodes[0]!)} title="Use the picked node">
          {nodes[0]}
        </Button>
      )}
    </span>
  );
}

function Text({ value, placeholder, label, onCommit }: { value: string; placeholder: string; label: string; onCommit: (raw: string) => boolean }) {
  const [draft, setDraft] = useState(value);
  const [bad, setBad] = useState(false);
  return (
    <Input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && setBad(!onCommit(draft))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(value);
      }}
      placeholder={placeholder}
      invalid={bad}
      mono
      aria-label={label}
    />
  );
}

function Grid({ value, label, onChange }: { value: JbeamValue[][]; label: string; onChange: (v: JbeamValue) => void }) {
  const set = (i: number, j: number, x: JbeamValue) => onChange(value.map((r, a) => (a === i ? r.map((c, b) => (b === j ? x : c)) : r)));
  return (
    <div className={styles.grid}>
      {value.map((r, i) => (
        <div key={i} className={styles.gridRow}>
          {r.map((c, j) => (
            <Text
              key={`${j}:${textOf(c)}`}
              value={textOf(c)}
              placeholder=""
              label={`${label}, row ${i + 1}, column ${j + 1}`}
              onCommit={(raw) => {
                const v = readValue(raw, c);
                if (v !== undefined) set(i, j, v);
                return v !== undefined;
              }}
            />
          ))}
          <IconButton size="sm" icon={Trash2} label={`Remove row ${i + 1}`} onClick={() => onChange(value.filter((_, a) => a !== i))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...value, [...value[value.length - 1]!]])}>
        Add a row
      </Button>
    </div>
  );
}

function Raw({ value, label, nodes, onChange }: { value: JbeamValue; label: string; nodes?: readonly string[] | undefined; onChange: (v: JbeamValue) => void }) {
  const [draft, setDraft] = useState(() => JSON.stringify(value, null, Array.isArray(value) && value.every((x) => typeof x !== 'object') ? 0 : 1));
  const [problem, setProblem] = useState<string | null>(null);
  const commit = () => {
    try {
      const v = parseJbeam(draft).value;
      setProblem(null);
      if (JSON.stringify(v) !== JSON.stringify(value)) onChange(v);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'This isn’t jbeam.');
    }
  };
  return (
    <div className={styles.raw}>
      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} rows={Math.min(10, draft.split('\n').length)} aria-label={label} className={styles.code} spellCheck={false} />
      {problem && <p className={styles.problem}>{problem}</p>}
      {nodes && nodes.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => onChange([...nodes])}>
          Use the {nodes.length} picked node{nodes.length === 1 ? '' : 's'}
        </Button>
      )}
    </div>
  );
}

/** Settings of a row or a section: what's set, what else the game knows there, and any other by name. */
export function SettingsList({ values, known, testid, onChange }: { values: JbeamObject; known: Settings; testid?: string; onChange: (v: JbeamObject) => void }) {
  const [key, setKey] = useState('');
  const left = Object.entries(known).filter(([k]) => !(k in values));
  const bad = key !== '' && (!JBEAM_KEY.test(key) || key in values);
  const add = (k: string) => onChange({ ...values, [k]: startValue(known[k]) });
  const addTyped = () => {
    if (!key || bad) return;
    add(key);
    setKey('');
  };
  return (
    <div className={jb.props} data-testid={testid}>
      {Object.entries(values).map(([k, v]) => (
        <div key={k} className={cx(jb.propRow, styles.setting)}>
          <span className={jb.propLabel}>
            {plain(k)}
            <code className={jb.propKey}>{k}</code>
          </span>
          <ValueField value={v} known={known[k]} label={plain(k)} onChange={(x) => onChange({ ...values, [k]: x })} />
          <IconButton size="sm" icon={Trash2} label={`Remove ${k}`} onClick={() => onChange(Object.fromEntries(Object.entries(values).filter(([x]) => x !== k)))} />
        </div>
      ))}
      <div className={styles.add}>
        {left.length > 0 && <Select value={undefined} onChange={add} placeholder={`Add a setting (${left.length} known)…`} options={left.map(([k, s]) => ({ value: k, label: s.n ? plain(k) : `${plain(k)} (no game car sets it)` }))} aria-label="Add a setting" />}
        <span className={styles.value}>
          <Input value={key} onChange={(e) => setKey(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && addTyped()} placeholder="Any other, by name" invalid={bad} mono aria-label="Setting name" />
          <IconButton size="sm" icon={Plus} label="Add it" disabled={!key || bad} onClick={addTyped} />
        </span>
      </div>
    </div>
  );
}
