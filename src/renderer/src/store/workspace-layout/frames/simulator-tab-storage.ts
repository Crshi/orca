const STORAGE_KEY = 'orca.desktop-created-server-tabs.v1'
type Records = Map<string, Set<string>>

function decode(raw: string | null): Records {
  const records: Records = new Map()
  try {
    const saved: unknown = JSON.parse(raw ?? '[]')
    for (const entry of Array.isArray(saved) ? saved : []) {
      const [env, workspace, ids] = Array.isArray(entry) ? entry : []
      if (typeof env === 'string' && typeof workspace === 'string' && Array.isArray(ids)) {
        records.set(`${env}\0${workspace}`, new Set(ids.filter((id) => typeof id === 'string')))
      }
    }
  } catch {}
  return records
}

/** Merge only this window's changes under the origin's lock. Failed writes remain in the overlay. */
export function createSimulatorTabStorage() {
  const edits = new Map<string, Map<string, boolean>>()
  let cache: Records | undefined
  let lastRaw: string | null
  let queued = false
  const invalidate = (event: StorageEvent) => {
    if (event.key === null || (event.key === STORAGE_KEY && event.newValue !== lastRaw)) {
      cache = undefined
    }
  }
  function read() {
    lastRaw = localStorage.getItem(STORAGE_KEY)
    cache = decode(lastRaw)
    for (const [key, changes] of edits) {
      const ids = cache.get(key) ?? new Set<string>()
      for (const [id, present] of changes) {
        if (ids.has(id) === present) {
          changes.delete(id)
        }
        ids[present ? 'add' : 'delete'](id)
      }
      if (!changes.size) {
        edits.delete(key)
      }
      cache.set(key, ids)
    }
    return cache
  }
  function current() {
    if (cache) {
      return cache
    }
    globalThis.window?.addEventListener?.('storage', invalidate)
    try {
      return read()
    } catch {
      cache = new Map()
      return cache
    }
  }
  function flush() {
    queued = false
    if (!edits.size) {
      return
    }
    try {
      const entries = [...read()]
        .filter(([, ids]) => ids.size)
        .map(([key, ids]) => [...key.split('\0'), [...ids]])
      const raw = entries.length ? JSON.stringify(entries) : null
      if (raw) {
        localStorage.setItem(STORAGE_KEY, raw)
      } else {
        localStorage.removeItem(STORAGE_KEY)
      }
      lastRaw = raw
      edits.clear()
    } catch {}
  }
  function update(key: string, updates: Iterable<[string, boolean]>) {
    const records = current()
    const ids = records.get(key) ?? new Set<string>()
    const changes = edits.get(key) ?? new Map<string, boolean>()
    let changed = false
    for (const [id, present] of updates) {
      if (ids.has(id) === present) {
        continue
      }
      changed = true
      ids[present ? 'add' : 'delete'](id)
      // Reversing an unsaved edit restores the persisted value.
      if (!changes.delete(id)) {
        changes.set(id, present)
      }
    }
    if (!changed) {
      return
    }
    if (ids.size) {
      records.set(key, ids)
    } else {
      records.delete(key)
    }
    if (!changes.size) {
      edits.delete(key)
      return
    }
    edits.set(key, changes)
    if (queued) {
      return
    }
    if (!globalThis.navigator?.locks) {
      return flush()
    }
    queued = true
    void navigator.locks.request(STORAGE_KEY, flush).catch(() => {
      queued = false
    })
  }
  return {
    get: (key: string, live = true) => (live ? current().get(key) : undefined),
    update,
    set: (key: string, id: string, present: boolean) => update(key, [[id, present]])
  }
}
