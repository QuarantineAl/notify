import { createContext, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { type NotifyOptions, type NotifyState, NotifyStore } from './store.js';
import type { NotificationItem } from './types.js';

const StoreContext = createContext<NotifyStore | null>(null);

export interface NotifyProviderProps extends NotifyOptions {
  children: ReactNode;
  // Off while nobody is logged in.
  enabled?: boolean;
}

// One store for the app: put it around everything that shows the bell.
// Options are read once, when it mounts.
export function NotifyProvider({ children, enabled = true, ...options }: NotifyProviderProps) {
  const [store] = useState(() => new NotifyStore(options));
  useEffect(() => {
    if (!enabled) return;
    store.start();
    return () => store.stop();
  }, [store, enabled]);
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

function useStore(): NotifyStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('Notify hooks need a <NotifyProvider> above them');
  return store;
}

function useSelect<T>(select: (state: NotifyState) => T): T {
  const store = useStore();
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.getState()),
    () => select(store.getState()),
  );
}

export interface UseNotifications {
  items: NotificationItem[];
  hasMore: boolean;
  loading: boolean;
  error: Error | null;
  loadMore: () => Promise<void>;
  refresh: () => Promise<void>;
  markRead: (ids: string[] | 'all') => Promise<void>;
}

export function useNotifications(): UseNotifications {
  const store = useStore();
  const items = useSelect((state) => state.items);
  const hasMore = useSelect((state) => state.hasMore);
  const loading = useSelect((state) => state.loading);
  const error = useSelect((state) => state.error);
  return {
    items,
    hasMore,
    loading,
    error,
    loadMore: () => store.loadMore(),
    refresh: () => store.refresh(),
    markRead: (ids) => store.markRead(ids),
  };
}

export function useUnreadCount(): number {
  return useSelect((state) => state.unread);
}

// Whether the live stream is open (otherwise the bell polls).
export function useNotifyStream(): { live: boolean } {
  return { live: useSelect((state) => state.live) };
}
