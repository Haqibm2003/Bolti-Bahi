import { createContext, use, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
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

/** Calls back with the live microphone level (0–1) while listening, where the device allows it. Pass a stable callback. */
// oxlint-disable-next-line react/only-export-components -- a hook on the same store
export function useMicLevel(onLevel: (level: number) => void): void {
  const store = use(StoreContext)
  useEffect(() => store?.voice.onLevel(onLevel), [store, onLevel])
}
