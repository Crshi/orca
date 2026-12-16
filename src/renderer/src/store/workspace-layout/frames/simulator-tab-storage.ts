const STORAGE_KEY = 'orca.desktop-created-server-tabs.v1'
type Records = Map<string, Set<string>>

function apply(records: Records, key: string, id: string, present: boolean): void {
  const ids = records.get(key) ?? new Set<string>()
  if (present) {
    ids.add(id)
    records.set(key, ids)
  } else {
    ids.delete(id)
    if (!ids.size) {
      records.delete(key)
    }
  }
}

/** Merge only this window's changes under the origin's lock. Failed writes remain in the overlay. */
export function createSimulatorTabStorage() {
  const edits = new Map<string, Map<string, boolean>>()
  let cache: Records | undefined
  let queued = false
  const invalidate = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      cache = undefined
    }
  }
  function read(): Records {
    const records: Records = new Map()
    const raw = localStorage.getItem(STORAGE_KEY)
    let saved: unknown
    try {
      saved = raw && JSON.parse(raw)
    } catch {}
    for (const entry of Array.isArray(saved) ? saved : []) {
      if (!Array.isArray(entry)) {
        continue
      }
      const [env, workspace, ids] = entry
      if (typeof env === 'string' && typeof workspace === 'string' && Array.isArray(ids)) {
        records.set(`${env}\0${workspace}`, new Set(ids.filter((id) => typeof id === 'string')))
      }
    }
    for (const [key, changes] of edits) {
      for (const [id, present] of changes) {
        apply(records, key, id, present)
      }
    }
    return records
  }
  function current() {
    if (!cache) {
      if (typeof window !== 'undefined') {
        window.addEventListener?.('storage', invalidate)
      }
      try {
        cache = read()
      } catch {
        cache = new Map()
      }
    }
    return cache
  }
  function flush() {
    queued = false
    try {
      const latest = read()
      const entries = [...latest].map(([key, ids]) => [...key.split('\0'), [...ids]])
      if (entries.length) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
      } else {
        localStorage.removeItem(STORAGE_KEY)
      }
      cache = latest
      edits.clear()
    } catch {}
  }
  return {
    get: (key: string) => current().get(key),
    set(key: string, id: string, present: boolean) {
      if ((current().get(key)?.has(id) ?? false) === present) {
        return
      }
      apply(current(), key, id, present)
      const changes = edits.get(key) ?? new Map<string, boolean>()
      changes.set(id, present)
      edits.set(key, changes)
      if (queued) {
        return
      }
      queued = true
      if (typeof navigator !== 'undefined' && navigator.locks) {
        void navigator.locks.request(STORAGE_KEY, flush).catch(() => {
          queued = false
        })
      } else {
        queueMicrotask(flush)
      }
    }
  }
}
