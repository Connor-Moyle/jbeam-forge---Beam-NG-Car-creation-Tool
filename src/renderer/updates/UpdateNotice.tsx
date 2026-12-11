import { useEffect, useState } from 'react';
import { CloudDownload, X } from 'lucide-react';
import { compareVersions } from '@shared/content/versions';
import type { AppRelease } from '@shared/content/types';
import { call } from '@renderer/diagnostics/ipc';
import { useSettingsStore } from '@renderer/app/stores/settings';
import { useDialogStore } from '@renderer/app/stores/dialogs';
import { Button } from '@renderer/ui/components/Button';
import styles from './UpdateNotice.module.css';

/** How often the app looks for a new version while it is open. */
const RECHECK_MS = 6 * 60 * 60 * 1000;
/** The first look waits until the app has settled. */
const FIRST_CHECK_MS = 8000;

/**
 * A new version on GitHub: a card in the corner, with Update (Downloads opens on the app's own
 * releases) and Later (not again for this version). Settings → Downloads → "Check for updates" turns
 * it off; pre-releases only count when that setting asks for them.
 */
export function UpdateNotice() {
  const enabled = useSettingsStore((s) => s.settings?.checkUpdatesOnStartup ?? false);
  const dismissed = useSettingsStore((s) => s.settings?.dismissedUpdate ?? null);
  const [newer, setNewer] = useState<{ current: string; release: AppRelease } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const look = () =>
      void call('updates:info')
        .then((info) => {
          const newest = info.releases[0];
          if (alive && newest && compareVersions(newest.version, info.current) > 0) setNewer({ current: info.current, release: newest });
        })
        .catch(() => undefined); // offline: say nothing
    const first = setTimeout(look, FIRST_CHECK_MS);
    const every = setInterval(look, RECHECK_MS);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [enabled]);

  if (!newer || dismissed === newer.release.version) return null;
  const later = () => void call('settings:update', { dismissedUpdate: newer.release.version }).catch(() => setNewer(null));
  const summary = newer.release.name.replace(/^JBeam Forge [\d.]+(-[\w.]+)?:\s*/i, '');
  return (
    <div className={`${styles.notice} jf-enter`} role="status" data-testid="update-notice">
      <CloudDownload className={styles.icon} aria-hidden />
      <div className={styles.text}>
        <strong>JBeam Forge {newer.release.version} is out</strong>
        <span>
          You have {newer.current}. {summary || 'See what changed in Downloads.'}
        </span>
        <div className={styles.buttons}>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              useDialogStore.getState().setDownloads('app');
              setNewer(null);
            }}
            data-testid="update-notice-open"
          >
            Update
          </Button>
          <Button size="sm" variant="ghost" onClick={later} data-testid="update-notice-later">
            Later
          </Button>
        </div>
      </div>
      <button type="button" className={styles.close} aria-label="Close" onClick={() => setNewer(null)}>
        <X aria-hidden />
      </button>
    </div>
  );
}
