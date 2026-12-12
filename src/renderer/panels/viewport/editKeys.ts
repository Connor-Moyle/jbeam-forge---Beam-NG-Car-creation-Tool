import { isKey } from '@renderer/app/keys';
import { useSettingsStore } from '@renderer/app/stores/settings';
import { selectBeamsOfSelection, selectTrianglesOfSelection, addTriangleFromSelection } from '@renderer/jbeam/commands';
import { addNodeAtSelection, connectSelection, deleteSelection, invertSelection, mergeSelection, mirrorSelection, moveSelection, selectAll, selectConnected, splitSelectedBeams } from '@renderer/structure/editCommands';
import { useEditStore } from '@renderer/structure/editStore';

/** Edit-mode keys. Returns true when the key was handled. */
export function editKey(e: KeyboardEvent, nudgeAxes: () => { right: readonly number[]; up: readonly number[] }): boolean {
  const edit = useEditStore.getState();
  if (isKey(e, 'nodeDelete')) deleteSelection();
  else if (isKey(e, 'nodeSelectAll')) selectAll();
  else if (isKey(e, 'nodeInvert')) invertSelection();
  else if (isKey(e, 'nodeConnected')) selectConnected();
  else if (isKey(e, 'nodeConnect')) connectSelection();
  else if (isKey(e, 'nodeMerge')) mergeSelection();
  else if (isKey(e, 'beamSplit')) splitSelectedBeams();
  else if (isKey(e, 'nodeMirror')) mirrorSelection();
  else if (isKey(e, 'nodeAdd')) addNodeAtSelection();
  else if (isKey(e, 'triAdd')) addTriangleFromSelection();
  else if (isKey(e, 'selectTris')) selectTrianglesOfSelection();
  else if (isKey(e, 'selectBeams')) selectBeamsOfSelection();
  else if (isKey(e, 'cancel') && (edit.nodes.length || edit.beams.length || edit.tris.length)) edit.clear();
  else if (e.key.startsWith('Arrow') && edit.nodes.length) {
    // The nudge step from Settings → Editing (5 mm); Shift × 5, Alt ÷ 5. Left/right and up/down follow the screen, snapped to the nearest axis.
    const base = (useSettingsStore.getState().settings?.nudgeMm ?? 5) / 1000;
    const step = e.shiftKey ? base * 5 : e.altKey ? base / 5 : base;
    const { right, up } = nudgeAxes();
    const dir = e.key === 'ArrowRight' ? right : e.key === 'ArrowLeft' ? right.map((v) => -v) : e.key === 'ArrowUp' ? up : up.map((v) => -v);
    moveSelection([dir[0]! * step, dir[1]! * step, dir[2]! * step], 'Nudge nodes');
  } else return false;
  return true;
}
