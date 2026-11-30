import { createContext, use, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AppApi } from '../contracts'
import { AppStore } from './appStore'

const StoreContext = createContext<AppStore | null>(null)

/** The store lives as long as the page. Tests pass their own. */
export function AppProvider({ store, children }: { store?: AppStore; children: ReactNode }) {
  const [value] = useState(() => store ?? new AppStore())
  return <StoreContext value={value}>{children}</StoreContext>
}

// oxlint-disable-next-line react/only-export-components -- the hook belongs with its provider
export function useApp(): AppApi {
  const store = use(StoreContext)
  if (!store) throw new Error('useApp needs an AppProvider')
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const voice = useSyncExternalStore(store.voice.subscribe, store.voice.getSnapshot)
  return useMemo(() => ({ ...state, ...store.actions, voice }), [state, store, voice])
}
