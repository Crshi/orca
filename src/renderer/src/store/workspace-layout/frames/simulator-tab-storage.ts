const STORAGE_KEY = 'orca.desktop-created-server-tabs.v1'
type Records = Map<string, Set<string>>
type Patch = { raw: string | null; changed: [string, string[] | null][] }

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
  let channel: BroadcastChannel | undefined
  let listening: typeof window | undefined
  // Storage and channel events may arrive in either order. A gap requires a fresh read.
  let storageRaw: string | null
  let awaitingPatch = false
  const invalidate = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) {
      return
    }
    const gap = event.oldValue !== undefined && event.oldValue !== storageRaw
    if (event.key === null || awaitingPatch || (gap && event.newValue !== storageRaw)) {
      cache = undefined
    }
    storageRaw = event.newValue
    awaitingPatch = storageRaw !== lastRaw
  }
  function listen() {
    listening = globalThis.window
    listening?.addEventListener?.('storage', invalidate)
    if (!listening?.BroadcastChannel) {
      return
    }
    try {
      channel = new listening.BroadcastChannel(STORAGE_KEY)
      channel.onmessage = ({ data }: MessageEvent<Patch>) => {
        if (!cache || !data || data.raw === lastRaw || !Array.isArray(data.changed)) {
          return
        }
        if (awaitingPatch && data.raw !== storageRaw) {
          cache = undefined
          return
        }
        for (const [key, ids] of data.changed) {
          if (ids) {
            cache.set(key, new Set(ids))
          } else {
            cache.delete(key)
          }
          applyEdits(cache, key)
        }
        awaitingPatch = false
        lastRaw = data.raw
      }
    } catch {}
  }
  function applyEdits(records: Records, key: string) {
    const changes = edits.get(key)
    if (!changes) {
      return
    }
    const ids = records.get(key) ?? new Set<string>()
    for (const [id, present] of changes) {
      if (ids.has(id) === present) {
        changes.delete(id)
      }
      ids[present ? 'add' : 'delete'](id)
    }
    if (!changes.size) {
      edits.delete(key)
    }
    if (ids.size) {
      records.set(key, ids)
    } else {
      records.delete(key)
    }
  }
  function read() {
    lastRaw = localStorage.getItem(STORAGE_KEY)
    awaitingPatch = false
    storageRaw = lastRaw
    cache = decode(lastRaw)
    for (const key of edits.keys()) {
      applyEdits(cache, key)
    }
    return cache
  }
  function current() {
    if (cache && !awaitingPatch) {
      return cache
    }
    if (!listening) {
      listen()
    }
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
      const records = read()
      const entries = [...records]
        .filter(([, ids]) => ids.size)
        .map(([key, ids]) => [...key.split('\0'), [...ids]])
      const raw = entries.length ? JSON.stringify(entries) : null
      if (raw) {
        localStorage.setItem(STORAGE_KEY, raw)
      } else {
        localStorage.removeItem(STORAGE_KEY)
      }
      lastRaw = storageRaw = raw
      const changed: Patch['changed'] = []
      for (const key of edits.keys()) {
        const ids = records.get(key)
        changed.push([key, ids?.size ? [...ids] : null])
      }
      edits.clear()
      channel?.postMessage({ raw, changed })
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
    close() {
      listening?.removeEventListener?.('storage', invalidate)
      channel?.close()
      channel = listening = undefined
      cache = undefined
    },
    get: (key: string, live = true) => (live ? current().get(key) : undefined),
    update,
    set: (key: string, id: string, present: boolean) => update(key, [[id, present]])
  }
}
