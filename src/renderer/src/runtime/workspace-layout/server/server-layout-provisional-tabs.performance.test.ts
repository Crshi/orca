// PR #70587: first-frame retention must not rescan rows, storage or unrelated launches per tab.
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import * as launches from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import * as registry from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { workspaceIdentityOf } from '../../../../../shared/window-ownership/window-claims'
import { useAppStore } from '@/store/index'
import { createTestStore } from '@/store/testing/app-store-test-fixture'
import * as tabs from '@/store/workspace-layout/frames/desktop-created-server-tabs'
import { isDesktopCreatedTabInFrameDrawnServerWorkspace as restricted } from '@/store/workspace-layout/frames/frame-drawn-desktop-created-tabs'
import { createSimulatorTabStorage } from '@/store/workspace-layout/frames/simulator-tab-storage'
import { setFrameDrawnServerWorkspaces } from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { ENV, WT } from './testing/server-layout-frames.test-fixture'
import { pendingChatLaunch } from './testing/server-layout-provisional-tabs.test-fixture'

vi.mock('../../web-session-tabs-sync/workspace-selection/mirrored-workspace-owner', () => ({
  mirroredRuntimeEnvironmentIdForWorkspace: () => ENV
}))
const host = toRuntimeExecutionHostId(ENV)
const stores: ReturnType<typeof createSimulatorTabStorage>[] = []
function storage() {
  const instance = createSimulatorTabStorage()
  stores.push(instance)
  return instance
}
const target = Object.assign(new EventTarget(), { api: {} })
const key = 'orca.desktop-created-server-tabs.v1'
const invalidate = (newValue?: string) =>
  target.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }))
const bucket = `${ENV}\0${WT}`
const locks = { request: (_: string, flush: () => void) => Promise.resolve().then(flush) }
let disk: string
const read = vi.fn<(name: string) => string | null>()
const write = vi.fn((_: string, v: string) => {
  disk = v
})
function quota() {
  throw new Error('quota')
}
beforeEach(() => {
  disk = '[]'
  read.mockImplementation((name) => (name === key ? disk : null))
  vi.stubGlobal('window', target)
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('localStorage', { getItem: read.mockClear(), setItem: write.mockClear() })
})
afterEach(() => {
  stores.splice(0).forEach((store) => store.close())
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  registry.clearStructuredLaunchStateStoreForTests()
  launches.resetStructuredAgentLaunchPersistenceForTests()
  setFrameDrawnServerWorkspaces(ENV, new Set())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([true, false])('merges stale caches under quota (locks %s)', async (locked) => {
  if (locked) {
    vi.stubGlobal('navigator', { locks })
  }
  const a = storage()
  const b = storage()
  b.get(bucket)
  a.set(bucket, 'a', true)
  b.set(bucket, 'b', true)
  expect(write).toHaveBeenCalledTimes(locked ? 0 : 2)
  await Promise.resolve()
  invalidate()
  expect(a.get(bucket)).toEqual(new Set(['a', 'b']))
  write.mockImplementationOnce(quota)
  a.update(bucket, [
    ['a', false],
    ['c', true]
  ])
  await Promise.resolve()
  invalidate()
  expect(a.get(bucket)).toEqual(new Set(['b', 'c']))
  a.set(bucket, 'd', true)
  await Promise.resolve()
  invalidate()
  expect(b.get(bucket)).toEqual(new Set(['b', 'c', 'd']))
})

it.each(['quota', 'lock'])('drops only unsaved pairs on %s failure', async (mode) => {
  const fresh = Array.from({ length: 1000 }, (_, i) => String(i))
  disk = JSON.stringify([[ENV, WT, ['removed', 'other']]])
  if (mode === 'lock') {
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('lock')) } })
  } else {
    vi.stubGlobal('localStorage', { getItem: read, setItem: quota })
  }
  const peer = storage()
  peer.set(bucket, 'removed', false)
  for (const id of fresh) {
    peer.set(bucket, id, true)
    await Promise.resolve()
    peer.set(bucket, id, false)
    await Promise.resolve()
  }
  // A peer publishing every fresh id exposes any stale deletion still in the overlay.
  disk = JSON.stringify([[ENV, WT, ['removed', ...fresh]]])
  invalidate(disk)
  expect(peer.get(bucket)).toEqual(new Set(fresh))
})

it('skips peer reads for unchanged events and nine unrelated workspaces without Simulators', () => {
  const peers = Array.from({ length: 9 }, () => storage())
  peers.forEach((peer) => peer.get(bucket))
  read.mockClear()
  invalidate(disk)
  peers.forEach((peer) => peer.get(bucket))
  expect(read).not.toHaveBeenCalled()
  storage().set(bucket, 'new', true)
  read.mockClear()
  const parse = vi.spyOn(JSON, 'parse')
  invalidate(disk)
  peers.forEach((peer, i) => peer.get(String(i), false))
  expect(read).not.toHaveBeenCalled()
  expect(parse).not.toHaveBeenCalled()
  expect(peers[0]!.get(bucket)).toEqual(new Set(['new']))
})

it.each([100, 1000])('indexes %i rows and batches Simulator changes', (n) => {
  const store = createTestStore()
  store
    .getState()
    .createUnifiedTab(WT, 'simulator', { id: 'sim', label: 'Simulator', executionHostId: host })
  const base = store.getState().unifiedTabsByWorktree[WT]![0]!
  const ids = Array.from({ length: n }, (_, i) => String(i))
  const rows = ids.map((id) => ({ ...base, id, entityId: id }))
  let visits = 0
  const mixed = [
    ...rows,
    { ...base, id: 'chat', contentType: 'agent-session' as const },
    { ...base, id: 'browser', contentType: 'browser' as const }
  ]
  const indexed = new Proxy(mixed, {
    get(array, k) {
      if (typeof k === 'string' && /^\d+$/.test(k)) {
        visits++
      }
      return Reflect.get(array, k)
    }
  })
  const state = { ...store.getState(), unifiedTabsByWorktree: { [WT]: indexed } }
  vi.spyOn(useAppStore, 'getState').mockReturnValue(state)
  disk = JSON.stringify([[ENV, WT, ['chat', 'browser']]])
  invalidate()
  const holds = tabs.desktopCreatedServerTabHolds(ENV, () => state)
  expect(['chat', 'browser'].map((id) => holds.isTabHeld(WT, id))).toEqual([false, false])
  const admit = () => tabs.reconcileDesktopCreatedServerTabs(state, ENV, WT, new Set(), true)
  admit()
  expect(write).toHaveBeenCalledTimes(1)
  read.mockClear()
  admit()
  expect(rows.every((row) => holds.isTabHeld(WT, row.id))).toBe(true)
  expect(visits).toBe(3 * (n + 2))
  expect(read).not.toHaveBeenCalled()
  expect(write).toHaveBeenCalledTimes(1)
  setFrameDrawnServerWorkspaces(ENV, new Set([WT]))
  expect(restricted(WT, '0')).toBe(true)
  const ownerByWorkspace = { [workspaceIdentityOf(host, WT)]: 'elsewhere' }
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace })
  disk = '[]'
  invalidate(disk)
  const chatOnly = { ...state, unifiedTabsByWorktree: { [WT]: indexed.slice(-2) } }
  tabs.reconcileDesktopCreatedServerTabs(chatOnly, ENV, WT, new Set(), false)
  expect(restricted(WT, 'chat')).toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(restricted(WT, '0')).toBe(false)
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  expect(restricted(WT, '0')).toBe(false)
  expect(read).toHaveBeenCalledTimes(1)
})

it.each([100, 1000])('never enumerates %i tombstones or cleans unrelated launches', (n) => {
  const store = createTestStore()
  const cancelled = { executionHostId: host, cancelledAt: Date.now() }
  const values = Array.from({ length: n }, (_, i) => ({ ...cancelled, sessionId: String(i) }))
  read.mockImplementation((name: string) =>
    name.includes('CancelledSessions') ? JSON.stringify(values) : null
  )
  const scan = vi.spyOn(launches, 'readStructuredAgentLaunchCancellationTombstoneSessionIds')
  const own = tabs.desktopCreatedServerTabHolds(ENV, store.getState)
  expect(values.every((row) => own.isTabHeld(WT, row.sessionId))).toBe(true)
  expect(tabs.desktopCreatedServerTabHolds('other', store.getState).isTabHeld(WT, '1')).toBe(false)
  expect(own.isTabHeld(WT, 'missing')).toBe(false)
  expect(scan).not.toHaveBeenCalled()
  const forget = vi.spyOn(tabs, 'forgetDesktopCreatedServerTabsOf')
  pendingChatLaunch('failed').callers.outcome = 'failed'
  registry.notifyStructuredLaunchListeners('failed')
  expect(forget).toHaveBeenCalledTimes(1)
  forget.mockClear()
  pendingChatLaunch('other')
  registry.notifyStructuredLaunchListeners('other')
  registry.notifyStructuredLaunchListeners('failed')
  expect(forget).not.toHaveBeenCalled()
})

it.each([100, 1000])('skips split claims for %i ordinary terminals but checks a held tab', (n) => {
  const store = createTestStore()
  store
    .getState()
    .createUnifiedTab(WT, 'terminal', { id: 'term', label: 'Terminal', executionHostId: host })
  const base = store.getState().unifiedTabsByWorktree[WT]![0]!
  const tabIds = Array.from({ length: n }, (_, i) => String(i))
  const rows = tabIds.map((id) => ({ ...base, id, entityId: id }))
  const id = 'chat'
  rows.push({ ...base, id, entityId: id, contentType: 'agent-session' })
  const state = { ...store.getState(), unifiedTabsByWorktree: { [WT]: rows } }
  const claim = { windowKey: 'elsewhere', tabIds }
  const splitByWorkspace = { [workspaceIdentityOf(host, WT)]: [claim] }
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {}, splitByWorkspace })
  const scans = vi.spyOn(tabIds, 'includes')
  const held = tabs.desktopCreatedServerTabHolds(ENV, () => state)
  expect(
    rows.some((row) => held.isTabHeld(WT, row.id) || held.keepsInMainGroups?.(WT, row.id))
  ).toBe(false)
  expect(scans).not.toHaveBeenCalled()
  tabIds.push(id)
  tabs.noteDesktopCreatedServerTab(ENV, WT, id)
  expect(held.isTabHeld(WT, id)).toBe(false)
  expect(scans).toHaveBeenCalledWith(id)
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  expect(held.isTabHeld(WT, id)).toBe(true)
  tabs.forgetDesktopCreatedServerTabsOf(WT, host, id)
})

it.each([750, 7500])('patches one of %i Simulator buckets across nine active peers', (n) => {
  const channels = new Set<Channel>()
  const sent = vi.fn()
  let deliver = () => {}
  class Channel {
    onmessage?: (event: { data: unknown }) => void
    constructor() {
      channels.add(this)
    }
    postMessage(data: unknown) {
      sent(data)
      deliver = () => {
        for (const peer of channels) {
          if (peer !== this) {
            peer.onmessage?.({ data })
          }
        }
      }
    }
    close() {
      channels.delete(this)
    }
  }
  const open = () => {
    const win = Object.assign(new EventTarget(), { BroadcastChannel: Channel })
    vi.stubGlobal('window', win)
    const cache = storage()
    cache.get(bucket)
    return { win, cache }
  }
  disk = JSON.stringify(Array.from({ length: n }, (_, i) => [ENV, String(i), [String(i)]]))
  const peers = Array.from({ length: 9 }, open)
  const writer = open()
  const changed = `${ENV}\0${n - 1}`
  const parse = vi.spyOn(JSON, 'parse')
  for (const add of [true, false]) {
    const oldValue = disk
    writer.cache.set(changed, 'new', add)
    const expected = add ? [String(n - 1), 'new'] : [String(n - 1)]
    expect(sent).toHaveBeenLastCalledWith({ raw: disk, changed: [[changed, expected]] })
    read.mockClear()
    parse.mockClear()
    if (add) {
      deliver()
      expect(peers[0]!.cache.get(changed)).toEqual(new Set(expected))
    }
    for (const { win } of peers) {
      win.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue: disk }))
    }
    if (!add) {
      deliver()
    }
    peers.forEach(({ cache }, i) => {
      expect(cache.get(`${ENV}\0${i}`)).toEqual(new Set([String(i)]))
    })
    expect(peers[8]!.cache.get(changed)).toEqual(new Set(expected))
    expect(read).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
  }
  const oldValue = disk
  writer.cache.set(changed, String(n - 1), false)
  expect(sent).toHaveBeenLastCalledWith({ raw: disk, changed: [[changed, null]] })
  const { win, cache } = peers[0]!
  win.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue: disk }))
  read.mockClear()
  expect(cache.get(changed)).toBeUndefined()
  expect(read).toHaveBeenCalledTimes(1)
  deliver()
  expect(peers[1]!.cache.get(changed)).toBeUndefined()
})
