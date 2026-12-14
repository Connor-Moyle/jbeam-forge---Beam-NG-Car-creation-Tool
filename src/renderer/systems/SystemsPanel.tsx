import { offerWorkspaceLesson, workspaceLesson } from '@renderer/help/lessons/workspaceLessons';
import { useGuide } from '@renderer/help/guide';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Cpu, FileCode2, Fuel, GraduationCap, Link2, Plus, SlidersHorizontal, Table2, Workflow, X, type LucideIcon } from 'lucide-react';
import { useProjectStore } from '@renderer/app/stores/project';
import { useEditStore } from '@renderer/structure/editStore';
import { loadFittedSets, useSetData } from '@renderer/suspension/commands';
import type { Project } from '@shared/project/schema';
import { GAME_SOURCE, plain, starters } from '@shared/systems/catalogue';
import { couplersOf, openTags } from '@shared/systems/couplers';
import { isTable, rowsOf, textOf } from '@shared/systems/sections';
import { SECTION_NAME, type System } from '@shared/systems/schema';
import { Badge } from '@renderer/ui/components/Badge';
import { Button } from '@renderer/ui/components/Button';
import { CollapsibleSection } from '@renderer/ui/components/CollapsibleSection';
import { EmptyState } from '@renderer/ui/components/EmptyState';
import { IconButton } from '@renderer/ui/components/IconButton';
import { Input } from '@renderer/ui/components/Input';
import { ScrollArea } from '@renderer/ui/components/ScrollArea';
import { cx } from '@renderer/ui/cx';
import jb from '@renderer/jbeam/Jbeam.module.css';
import own from '@renderer/moving/Moving.module.css';
import { addSection, addSystem, changeGameSystem, deleteCoupler, fittedSystems, systemIssues, newCoupler, removeCarFile, removeGameSystem, removeSystem, useSystemsUi, type SystemPick } from './commands';
import { CarFileEditor, CouplerEditor, SystemEditor } from './editors';
import styles from './Systems.module.css';

/**
 * Systems workspace: couplers, and everything else the game's jbeam has that no other workspace
 * edits (powertrain devices, controllers, tanks, rails, thrusters…). The list on the left, the
 * picked one on the right.
 */

const SHOWN = 80;

function iconFor(sections: System['sections']): LucideIcon {
  if ('powertrain' in sections) return Workflow;
  if ('energyStorage' in sections) return Fuel;
  if ('controller' in sections) return Cpu;
  return Object.values(sections).some((v) => isTable(v)) ? Table2 : SlidersHorizontal;
}

function useFitted(doc: Project | null) {
  const data = useSetData((s) => s.data);
  const ids = doc ? [...doc.axles.map((a) => a.fitted?.setId), doc.powertrain.engine?.setId, doc.powertrain.gearbox?.setId].filter(Boolean).join('|') : '';
  useEffect(() => {
    if (ids) void loadFittedSets();
  }, [ids]);
  return useMemo(() => (doc ? fittedSystems(doc, data) : []), [doc, data]);
}

export function SystemsPanel() {
  const doc = useProjectStore((s) => s.doc);
  const picked = useSystemsUi((s) => s.picked);
  const pick = useSystemsUi((s) => s.pick);
  const editNodes = useEditStore((s) => s.nodes);
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const couplers = useMemo(() => (doc ? couplersOf(doc) : []), [doc]);
  const hitches = useMemo(() => (doc ? openTags(doc) : []), [doc]);
  const fitted = useFitted(doc);
  useEffect(() => offerWorkspaceLesson('systems'), []);
  const offered = useMemo(() => starters().filter((s) => !q || `${s.label} ${s.id} ${s.about}`.toLowerCase().includes(q)), [q]);
  // Nodes are picked in edit mode: it comes on with the workspace.
  const hasNodes = (doc?.nodes.length ?? 0) > 0;
  useEffect(() => {
    if (hasNodes && !useEditStore.getState().active) useEditStore.getState().setActive(true);
  }, [hasNodes]);
  if (!doc) return null;
  if (!doc.parts.length) return <EmptyState icon={Cpu} message="Sort the model into parts first (Auto-classify in the Scene panel); then couplers, powertrain devices and the game’s other systems can be added here." />;

  const systems = (doc.systems ?? []).filter((s) => Object.keys(s.sections).length);
  const removed = new Set((doc.systems ?? []).flatMap((s) => s.remove ?? []));
  const problems = systemIssues(doc, fitted);
  const partName = (id: string) => doc.parts.find((p) => p.id === id)?.displayName ?? 'no part';
  const changed = new Set(systems.filter((s) => s.replaces).flatMap((s) => [...rowsOf(s.sections.powertrain).rows, ...rowsOf(s.sections.energyStorage).rows].map((r) => textOf(r.values.name))));
  const row = (p: NonNullable<SystemPick>, Icon: LucideIcon, title: string, meta: string, remove: () => void, off?: boolean) => (
    <li key={JSON.stringify(p)} className={own.item}>
      <button type="button" className={cx(own.row, JSON.stringify(p) === JSON.stringify(picked) && own.rowOn)} onClick={() => pick(p)} data-testid="systems-row">
        <Icon className={own.icon} aria-hidden />
        <span className={own.name}>{title}</span>
        {off && (
          <Badge tone="neutral" className={own.badge}>
            Off
          </Badge>
        )}
        <span className={own.meta}>{meta}</span>
      </button>
      <IconButton size="sm" icon={X} label={`Remove ${title}`} onClick={remove} data-testid="systems-remove" />
    </li>
  );

  return (
    <ScrollArea className={jb.scroll}>
      <div className={own.panel} data-testid="systems">
        <section data-testid="systems-couplers">
          <header className={own.head}>
            <span className={own.title}>Couplers{couplers.length ? ` (${couplers.length})` : ''}</span>
            <IconButton size="sm" icon={GraduationCap} label="Tutorial: systems, step by step" onClick={() => useGuide.getState().start(workspaceLesson('systems'))} data-testid="systems-tutorial" />
            <Button size="sm" icon={Plus} disabled={editNodes.length !== 1 && editNodes.length !== 2} onClick={() => newCoupler(editNodes)} title="Pick two nodes in the 3D view to lock together, or one for a hitch" data-testid="systems-add-coupler">
              {editNodes.length === 1 ? 'Make a hitch' : 'Couple nodes'}
            </Button>
          </header>
          {couplers.length ? (
            <ul className={own.list}>{couplers.slice(0, SHOWN).map((c) => row({ kind: 'coupler', node: c.node }, Link2, c.tag, c.holds.length ? `${c.node} holds ${c.holds.join(', ')}` : `${c.node} · grabs another vehicle’s ${c.tag}`, () => deleteCoupler(c.node)))}</ul>
          ) : (
            <p className={own.note}>Nodes the game locks together: lights on a truck’s frame, parts that clip on, tow hitches. Pick two nodes in the 3D view, the one that grabs first, then Couple nodes. One node makes a hitch.</p>
          )}
          {hitches.length > 0 && (
            <p className={own.note}>
              For another vehicle to grab: {hitches.slice(0, 12).map((h) => `${h.node} (${h.tag})`).join(', ')}
              {hitches.length > 12 ? ` and ${hitches.length - 12} more` : ''}.
            </p>
          )}
        </section>

        <section data-testid="systems-own">
          <header className={own.head}>
            <span className={own.title}>On this car{systems.length ? ` (${systems.length})` : ''}</span>
          </header>
          {problems.slice(0, 12).map((p, i) => (
            <button key={i} type="button" className={styles.warn} onClick={() => pick({ kind: 'system', id: p.id })}>
              {p.text}
            </button>
          ))}
          {systems.length ? (
            <ul className={own.list}>{systems.map((s) => row({ kind: 'system', id: s.id }, iconFor(s.sections), s.label, `${partName(s.partId)} · ${Object.keys(s.sections).join(', ')}`, () => removeSystem(s.id), s.off))}</ul>
          ) : (
            <p className={own.note}>Nothing added yet. Pick from the list below; nodes picked in the 3D view go into the new one.</p>
          )}
        </section>

        {(doc.carFiles?.length ?? 0) > 0 && (
          <section data-testid="systems-files">
            <header className={own.head}>
              <span className={own.title}>The car’s own files ({doc.carFiles!.length})</span>
            </header>
            <ul className={own.list}>{doc.carFiles!.map((f) => row({ kind: 'file', path: f.path }, FileCode2, f.path.replace(/^.*\//, ''), f.path.endsWith('.lua') ? 'Lua its controllers run' : f.path.startsWith('inputmaps') ? 'Keys' : 'What its keys and switches do', () => removeCarFile(f.path)))}</ul>
          </section>
        )}

        {fitted.length > 0 && (
          <CollapsibleSection id="systems-fitted" title={`From the fitted engine, gearbox and suspensions (${fitted.length})`} defaultOpen={false}>
            <ul className={own.list} data-testid="systems-fitted">
              {fitted.map((f) => (
                <li key={`${f.section}:${f.name}`} className={own.item}>
                  <button type="button" className={own.row} disabled={changed.has(f.name)} onClick={() => changeGameSystem(f)} title="Change it: a copy opens on the right and takes its place in the car">
                    {f.section === 'powertrain' ? <Workflow className={own.icon} aria-hidden /> : <Fuel className={own.icon} aria-hidden />}
                    <span className={own.name}>{f.name}</span>
                    {(changed.has(f.name) || removed.has(f.name)) && (
                      <Badge tone={removed.has(f.name) ? 'warning' : 'success'} className={own.badge}>
                        {removed.has(f.name) ? 'Left out' : 'Changed'}
                      </Badge>
                    )}
                    <span className={own.meta}>
                      {plain(f.type)} · {f.set}
                    </span>
                  </button>
                  <IconButton size="sm" icon={removed.has(f.name) ? Plus : X} label={removed.has(f.name) ? `Put ${f.name} back` : `Leave ${f.name} out of the car`} onClick={() => removeGameSystem(f.name, !removed.has(f.name))} />
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        )}

        <section data-testid="systems-add">
          <header className={own.head}>
            <span className={own.title}>Add</span>
          </header>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search devices, controllers, sections" aria-label="Search what to add" data-testid="systems-search" />
          {[...new Set(offered.map((s) => s.group))].map((g) => {
            const list = offered.filter((s) => s.group === g);
            return (
              <div key={g}>
                <p className={styles.group}>
                  {g} ({list.length})
                </p>
                <ul className={own.list}>
                  {list.slice(0, q ? 40 : 8).map((s) => (
                    <li key={s.id}>
                      <button type="button" className={own.suggest} onClick={() => addSystem(s.id)} data-testid={`systems-add-${s.id}`}>
                        <Plus className={own.icon} aria-hidden />
                        <span className={own.name}>{s.label}</span>
                        <span className={own.meta}>{s.about}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!q && list.length > 8 && <p className={own.note}>{list.length - 8} more: search for them.</p>}
              </div>
            );
          })}
          {SECTION_NAME.test(query.trim()) && (
            <Button size="sm" icon={Plus} onClick={() => addSection(query.trim())} data-testid="systems-add-own">
              Add a section called {query.trim()}
            </Button>
          )}
          <p className={own.note}>Lists read from {GAME_SOURCE}.</p>
        </section>
      </div>
    </ScrollArea>
  );
}

/** Systems workspace, right: the picked coupler or system. */
export function SystemPanel() {
  const picked = useSystemsUi((s) => s.picked);
  return (
    <ScrollArea className={jb.scroll}>
      <div className={jb.body} data-testid="system">
        {picked?.kind === 'coupler' ? <CouplerEditor key={picked.node} node={picked.node} /> : picked?.kind === 'system' ? <SystemEditor key={picked.id} id={picked.id} /> : picked?.kind === 'file' ? <CarFileEditor key={picked.path} path={picked.path} /> : <EmptyState icon={Cpu} message="Pick a coupler or a system on the left to change it, or add one." />}
      </div>
    </ScrollArea>
  );
}
