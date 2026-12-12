import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ContentKind } from '@shared/content/manifest';
import { GAME_LIBRARY } from '@shared/content/library';
import type { GameLibraryItem } from '@ingame/platform';
import { gameApi } from '@ingame/currentCar';
import { useUiStore } from '@renderer/app/stores/ui';
import { Button } from '@renderer/ui/components/Button';
import { Callout } from '@renderer/ui/components/Callout';
import { Input } from '@renderer/ui/components/Input';
import { errorText } from './format';
import styles from './Downloads.module.css';

const WHERE: Record<ContentKind, { many: string; used: string }> = {
  textures: { many: 'textures', used: 'the Materials library' },
  meshes: { many: 'meshes', used: 'Objects' },
  scripts: { many: 'scripts', used: 'the Scripts tab' },
};

/** Downloads, inside the game: what the desktop app put here. The game's interface has no internet. */
export function GameLibrary({ kind, onCount }: { kind: ContentKind; onCount: (kind: ContentKind, n: number) => void }) {
  const [items, setItems] = useState<GameLibraryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const load = () => {
    gameApi()
      ?.library?.(kind)
      .then((l) => {
        setItems(l);
        onCount(kind, l.length);
      })
      .catch((err: unknown) => setError(errorText(err)));
  };
  useEffect(load, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (gone: GameLibraryItem[]) => {
    try {
      await gameApi()?.libraryRemove?.(kind, gone.map((i) => i.path));
      useUiStore.getState().pushStatus(`Removed ${gone.length === 1 ? gone[0]!.name : `${gone.length} ${WHERE[kind].many}`}.`, 'info', 5000);
    } catch (err) {
      setError(errorText(err));
    }
    load();
  };
  const shown = (items ?? []).filter((i) => `${i.name} ${i.category}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className={styles.window} data-testid={`game-library-${kind}`}>
      <Callout tone="info" title={`Get more ${WHERE[kind].many} with the desktop app`}>
        The game’s interface can’t reach the internet. In JBeam Forge on your desktop, open Downloads → {WHERE[kind].many[0]!.toUpperCase() + WHERE[kind].many.slice(1)}, download what you want and press “Use in the game too”. They show up here and in {WHERE[kind].used}. You can also put a pack’s folders in {GAME_LIBRARY}/{kind} yourself.
      </Callout>
      {error && <Callout tone="danger">{error}</Callout>}
      {items && items.length > 0 && (
        <>
          <div className={styles.row}>
            <Input className={styles.search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${WHERE[kind].many}`} aria-label={`Search ${WHERE[kind].many}`} />
            <span className={styles.grow} />
            <Button size="sm" variant="ghost" icon={Trash2} disabled={!shown.length} onClick={() => void remove(shown)} data-testid={`game-library-${kind}-remove-all`}>
              Remove {shown.length === items.length ? 'all' : `these ${shown.length}`}
            </Button>
          </div>
          <ul className={styles.list} data-testid={`game-library-${kind}-items`}>
            {shown.slice(0, 400).map((i) => (
              <li key={i.path} className={styles.item}>
                <span />
                <div>
                  <div className={styles.itemName}>{i.name}</div>
                  <div className={styles.itemMeta}>{i.category}</div>
                </div>
                <span />
                <span />
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void remove([i])} aria-label={`Remove ${i.name}`} />
              </li>
            ))}
            {!shown.length && <li className={styles.item}>Nothing matches.</li>}
          </ul>
        </>
      )}
      {items?.length === 0 && <p className={styles.note}>None here yet.</p>}
    </div>
  );
}
