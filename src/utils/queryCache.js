import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { api } from './api.js'

// A small stale-while-revalidate cache.
//
// - The last response for each key is kept in memory and in sessionStorage,
//   so going back to a page (or reloading it) paints instantly from cache
//   while a fresh copy loads in the background.
// - Identical requests in flight are shared instead of sent twice.
// - Pages can patch cached data after a mutation (setQueryData) so the UI
//   updates immediately without waiting for a full reload.

const STORAGE_PREFIX = 'bmx:q:'
const MAX_STORED_BYTES = 1_500_000

const entries = new Map() // key -> { data, ts, error }
const inflight = new Map() // key -> Promise
const listeners = new Map() // key -> Set<fn>

// Cache entries are scoped to the signed-in account so one user never sees
// another user's cached data in the same browser tab.
function scope() {
  try {
    const token = localStorage.getItem('bodymax_token') || ''
    return token.slice(-16) || 'anon'
  } catch {
    return 'anon'
  }
}

const fullKey = (key) => `${scope()}|${key}`

function readStored(fk) {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + fk)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeStored(fk, entry) {
  try {
    const raw = JSON.stringify({ data: entry.data, ts: entry.ts })
    if (raw.length > MAX_STORED_BYTES) return
    sessionStorage.setItem(STORAGE_PREFIX + fk, raw)
  } catch {
    // Storage full or unavailable: the in-memory cache still works.
  }
}

function getEntry(key) {
  const fk = fullKey(key)
  let entry = entries.get(fk)
  if (!entry) {
    const stored = readStored(fk)
    if (stored) {
      entry = { data: stored.data, ts: stored.ts, error: null }
      entries.set(fk, entry)
    }
  }
  return entry || null
}

const versions = new Map() // key -> number, bumped on every change

function emit(key) {
  const fk = fullKey(key)
  versions.set(fk, (versions.get(fk) || 0) + 1)
  const set = listeners.get(fk)
  if (set) set.forEach((fn) => fn())
}

function setEntry(key, entry) {
  const fk = fullKey(key)
  entries.set(fk, entry)
  if (entry.data !== undefined) writeStored(fk, entry)
  emit(key)
}

export function getQueryData(key) {
  return getEntry(key)?.data
}

export function setQueryData(key, updater) {
  const prev = getEntry(key)
  const data = typeof updater === 'function' ? updater(prev?.data) : updater
  setEntry(key, { data, ts: prev?.ts || Date.now(), error: null })
}

export function fetchQuery(key, fetcher) {
  const fk = fullKey(key)
  if (inflight.has(fk)) return inflight.get(fk)
  const promise = fetcher()
    .then((data) => {
      setEntry(key, { data, ts: Date.now(), error: null })
      return data
    })
    .catch((error) => {
      const prev = getEntry(key)
      entries.set(fk, { data: prev?.data, ts: prev?.ts || 0, error })
      emit(key)
      throw error
    })
    .finally(() => {
      inflight.delete(fk)
      emit(key)
    })
  inflight.set(fk, promise)
  emit(key)
  return promise
}

// Always asks the server (never joins a request already in flight, which could
// predate a change just made) and ignores answers that arrive out of order.
const latest = new Map() // key -> sequence number of the newest request

export async function refetchQuery(key, fetcher) {
  const fk = fullKey(key)
  const seq = (latest.get(fk) || 0) + 1
  latest.set(fk, seq)
  const data = await fetcher()
  if (latest.get(fk) !== seq || fk !== fullKey(key)) return getEntry(key)?.data
  setEntry(key, { data, ts: Date.now(), error: null })
  return data
}

// Warm the cache ahead of navigation (e.g. on hover). Skips fresh entries.
export function prefetchQuery(key, fetcher, staleTime = 20_000) {
  const entry = getEntry(key)
  if (entry && Date.now() - entry.ts < staleTime) return
  fetchQuery(key, fetcher).catch(() => {})
}

function subscribe(key, fn) {
  const fk = fullKey(key)
  if (!listeners.has(fk)) listeners.set(fk, new Set())
  listeners.get(fk).add(fn)
  return () => listeners.get(fk)?.delete(fn)
}

export function useQuery(key, fetcher, { staleTime = 10_000, enabled = true } = {}) {
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  const snapshot = useCallback(() => versions.get(fullKey(key)) || 0, [key])
  useSyncExternalStore(useCallback((fn) => subscribe(key, fn), [key]), snapshot)

  const entry = getEntry(key)
  const fetching = inflight.has(fullKey(key))

  const load = useCallback(() => fetchQuery(key, () => fetcherRef.current()), [key])

  // Called after a change: a request already on its way may have been answered
  // before that change, so wait for it and then ask again.
  const refresh = useCallback(async () => {
    const pending = inflight.get(fullKey(key))
    if (pending) await pending.catch(() => {})
    return load()
  }, [key, load])

  useEffect(() => {
    if (!enabled) return
    const current = getEntry(key)
    if (!current || Date.now() - current.ts > staleTime) {
      load().catch(() => {})
    }
  }, [key, enabled, staleTime, load])

  // Re-sync when the tab regains focus, so a second device's changes show up.
  useEffect(() => {
    if (!enabled) return
    const onFocus = () => {
      const current = getEntry(key)
      if (!current || Date.now() - current.ts > staleTime) load().catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [key, enabled, staleTime, load])

  const mutate = useCallback((updater) => setQueryData(key, updater), [key])

  return {
    data: entry?.data,
    error: entry?.error || null,
    loading: entry?.data === undefined && !entry?.error,
    refreshing: fetching && entry?.data !== undefined,
    updatedAt: entry?.ts || 0,
    refresh,
    mutate,
  }
}

// ---- Event workspace ------------------------------------------------------

export const workspaceKey = (eventId, view) => `workspace:${view}:${eventId}`

export const fetchWorkspace = (eventId, view) => () =>
  api(`/event-workspace?eventId=${eventId}&view=${view}`)

export function useEventWorkspace(eventId, view) {
  return useQuery(workspaceKey(eventId, view), fetchWorkspace(eventId, view))
}

export function prefetchWorkspace(eventId, view) {
  if (!eventId) return
  prefetchQuery(workspaceKey(eventId, view), fetchWorkspace(eventId, view))
}
