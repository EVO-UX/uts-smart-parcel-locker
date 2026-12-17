'use client';
import { useCallback, useEffect, useState } from 'react';
import { limitToLast, onValue, orderByChild, query, ref } from 'firebase/database';
import { firebaseClient, firebaseConfigured } from '@/lib/firebase/client';
import { previewState } from '@/lib/preview';
const previewData = previewState();
import {
  emptyState,
  emptyLocker,
  type PublicData,
  type PrivateData,
  type Locker,
  type Activity,
} from '@/lib/model';
export function usePublicData(preview = false) {
  const connected = useDatabaseConnection();
  const [data, setData] = useState<PublicData>(emptyState().public);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unconfigured' | 'error'>(
    firebaseConfigured ? 'loading' : 'unconfigured',
  );
  useEffect(() => {
    const c = firebaseClient();
    if (!c) return;
    return onValue(
      ref(c.database, 'state/public'),
      (snap) => {
        if (snap.exists()) {
          setData(snap.val());
          setStatus('ready');
        } else setStatus('unconfigured');
      },
      () => setStatus('error'),
    );
  }, []);
  return {
    data: preview ? previewData.public : data,
    status: preview
      ? ('ready' as const)
      : status === 'ready' && connected !== true
        ? connected === false
          ? ('error' as const)
          : ('loading' as const)
        : status === 'loading' && connected === false
          ? ('error' as const)
          : status,
  };
}
export function usePrivateData(enabled: boolean, preview = false) {
  const connected = useDatabaseConnection();
  const [data, setData] = useState<PrivateData>(emptyState().private);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [previewLogs, setPreviewLogs] = useState<Record<string, Activity>>({});
  const [previewLogError, setPreviewLogError] = useState(false);
  const refreshPreviewLogs = useCallback(async () => {
    if (!preview) return;
    const response = await fetch('/api/preview/open', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load the local activity log.');
    setPreviewLogs(await response.json());
    setPreviewLogError(false);
  }, [preview]);
  useEffect(() => {
    if (!preview) return;
    const controller = new AbortController();
    void fetch('/api/preview/open', { cache: 'no-store', signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Activity log unavailable.');
        return response.json();
      })
      .then(setPreviewLogs)
      .catch((error) => {
        if (error.name !== 'AbortError') setPreviewLogError(true);
      });
    return () => controller.abort();
  }, [preview]);
  useEffect(() => {
    const c = firebaseClient();
    if (!c || !enabled) return;
    const fields = [
      'lockers',
      'students',
      'device',
      'commands',
      'activityLogs',
      'collectionHistory',
    ] as const;
    return (() => {
      const removers = fields.map((field) => {
        const path = ref(c.database, `state/private/${field}`);
        const source = ['commands', 'activityLogs', 'collectionHistory'].includes(field)
          ? query(path, orderByChild(field === 'commands' ? 'createdAt' : 'at'), limitToLast(50))
          : path;
        return onValue(
          source,
          (snap) => {
            const raw = snap.val();
            const value =
              field === 'lockers'
                ? Object.fromEntries(
                    Object.entries({ ...emptyState().private.lockers, ...raw }).map(([key, l]) => [
                      key,
                      { ...emptyLocker((l as Locker).id), ...(l as Locker) },
                    ]),
                  )
                : field === 'device'
                  ? { ...emptyState().private.device, ...raw }
                  : (raw ?? emptyState().private[field]);
            setData((current) => ({ ...current, [field]: value }));
            if (field === 'lockers') setStatus('ready');
          },
          () => setStatus('error'),
        );
      });
      return () => removers.forEach((remove) => remove());
    })();
  }, [enabled]);
  return {
    refreshPreviewLogs,
    data: preview
      ? {
          ...previewData.private,
          activityLogs: previewLogs,
          lockers: {
            ...previewData.private.lockers,
            locker_01: {
              ...previewData.private.lockers.locker_01,
              ...(Object.values(previewLogs)
                .filter((x) => ['Manual open (preview)', 'Manual close (preview)'].includes(x.type))
                .at(-1)?.type === 'Manual open (preview)'
                ? { operation: 'ADMIN_OPEN', door: 'OPEN_COMMANDED' as const, busy: true }
                : {}),
            },
          },
        }
      : data,
    status: preview
      ? previewLogError
        ? ('error' as const)
        : ('ready' as const)
      : connected === false
        ? ('error' as const)
        : status === 'ready' && connected !== true
          ? ('loading' as const)
          : status,
  };
}
function useDatabaseConnection() {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    const client = firebaseClient();
    if (!client) return;
    let seenConnection = false;
    let firebaseConnected = false;
    const updateConnection = () => {
      if (navigator.onLine === false) setConnected(false);
      else if (firebaseConnected) setConnected(true);
      else if (seenConnection) setConnected(false);
    };
    const timeout = setTimeout(() => setConnected(false), 15000);
    window.addEventListener('offline', updateConnection);
    window.addEventListener('online', updateConnection);
    const unsubscribe = onValue(ref(client.database, '.info/connected'), (snap) => {
      firebaseConnected = snap.val() === true;
      if (snap.val() === true) {
        seenConnection = true;
        clearTimeout(timeout);
      }
      updateConnection();
    });
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('offline', updateConnection);
      window.removeEventListener('online', updateConnection);
      unsubscribe();
    };
  }, []);
  return connected;
}
export function useNow() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
