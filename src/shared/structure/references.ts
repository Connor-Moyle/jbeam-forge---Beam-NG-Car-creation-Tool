import type { Project } from '../project/schema';
import { presentSections, renameInSections } from '../systems/sections';

type Doc = Partial<Pick<Project, 'hydros' | 'hinges' | 'systems' | 'beams'>>;

/** Nodes renamed or merged: the rams, hinges, latches and systems that name them follow. */
export function followNodes(doc: Doc, to: (id: string) => string): void {
  for (const h of doc.hydros ?? []) {
    h.id1 = to(h.id1);
    h.id2 = to(h.id2);
  }
  if (doc.hydros?.some((h) => h.id1 === h.id2)) doc.hydros = doc.hydros.filter((h) => h.id1 !== h.id2);
  for (const h of doc.hinges ?? []) {
    if (h.latchNodes) h.latchNodes = [to(h.latchNodes[0]), to(h.latchNodes[1])];
    for (const m of h.moreLatches ?? []) m.nodes = [to(m.nodes[0]), to(m.nodes[1])];
    for (const said of [h.said, ...(h.moreLatches ?? []).map((m) => m.said)]) {
      if (said?.first) said.first = to(said.first);
      for (const p of said?.pairs ?? []) p.nodes = [to(p.nodes[0]), to(p.nodes[1])];
      for (const f of [said, ...(said?.pairs ?? [])]) if (f?.force) f.force = [to(f.force[0]), to(f.force[1])];
    }
  }
  for (const b of doc.beams ?? []) if (typeof b.options?.id3 === 'string') b.options.id3 = to(b.options.id3);
  for (const s of doc.systems ?? []) s.sections = renameInSections(s.sections, to);
}

/** Nodes deleted: the rams on them and the systems' rows that name them go too. */
export function dropNodes(doc: Doc, gone: ReadonlySet<string>): void {
  if (doc.hydros?.some((h) => gone.has(h.id1) || gone.has(h.id2))) doc.hydros = doc.hydros.filter((h) => !gone.has(h.id1) && !gone.has(h.id2));
  for (const h of doc.hinges ?? []) {
    if (h.latchNodes?.some((id) => gone.has(id))) delete h.latchNodes;
    if (h.moreLatches?.some((m) => m.nodes.some((id) => gone.has(id)))) h.moreLatches = h.moreLatches.filter((m) => !m.nodes.some((id) => gone.has(id)));
  }
  for (const b of doc.beams ?? [])
    if (b.options && typeof b.options.id3 === 'string' && gone.has(b.options.id3)) {
      delete b.options.id3;
      if (b.options.beamType === '|LBEAM') delete b.options.beamType;
    }
  for (const s of doc.systems ?? []) s.sections = presentSections(s.sections, (id) => !gone.has(id));
}
