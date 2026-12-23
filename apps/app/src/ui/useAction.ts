import { useCallback, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { useToast } from './Toast';

/**
 * Runs one async action at a time: a second tap while the first is still working does
 * nothing (two taps on "Create" used to make two groups), and a failure is said out loud
 * instead of leaving the button spinning.
 */
export function useAction(): [busy: boolean, run: (action: () => Promise<void>) => void] {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(
    (action: () => Promise<void>) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      action()
        .catch((e: unknown) => {
          console.error('[halaqa] action failed', e);
          toast(t.actionFailed, { tone: 'error' });
        })
        .finally(() => {
          running.current = false;
          setBusy(false);
        });
    },
    [t, toast],
  );
  return [busy, run];
}
