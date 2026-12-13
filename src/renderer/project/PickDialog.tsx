import { useState } from 'react';
import type { PendingPick } from '@renderer/app/stores/dialogs';
import { Button } from '@renderer/ui/components/Button';
import { Input } from '@renderer/ui/components/Input';
import { Modal } from '@renderer/ui/components/Modal';
import { ScrollArea } from '@renderer/ui/components/ScrollArea';
import { cx } from '@renderer/ui/cx';
import styles from './PickDialog.module.css';

/** One of a list, with a search box once there are many. */
export function PickDialog({ pick, onAnswer }: { pick: PendingPick; onAnswer: (value: string | null) => void }) {
  const [value, setValue] = useState(pick.current ?? pick.options[0]?.value ?? null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = pick.options.filter((o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
  return (
    <Modal
      open
      size="sm"
      onOpenChange={(open) => {
        if (!open) onAnswer(null);
      }}
      title={pick.title}
      footer={
        <>
          <Button variant="ghost" onClick={() => onAnswer(null)} data-testid="pick-cancel">
            Cancel
          </Button>
          <Button variant="primary" disabled={value === null} onClick={() => onAnswer(value)} data-testid="pick-ok">
            {pick.confirm}
          </Button>
        </>
      }
    >
      <div className={styles.body} data-testid="pick-dialog">
        {pick.message && <p className={styles.message}>{pick.message}</p>}
        {pick.options.length > 10 && <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search the list" data-testid="pick-search" />}
        <ScrollArea className={styles.scroll}>
          <ul className={styles.list}>
            {shown.map((o) => (
              <li key={o.value}>
                <button type="button" className={cx(styles.row, o.value === value && styles.on)} aria-pressed={o.value === value} onClick={() => setValue(o.value)} onDoubleClick={() => onAnswer(o.value)} data-pick={o.value}>
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && <p className={styles.message}>Nothing by that name.</p>}
        </ScrollArea>
      </div>
    </Modal>
  );
}
