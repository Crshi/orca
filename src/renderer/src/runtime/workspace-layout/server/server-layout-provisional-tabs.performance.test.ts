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
const key = 'orca.desktop-created-server-tabs.v1'
const subscribe = vi.fn()
const channel = vi.fn()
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
  vi.stubGlobal('BroadcastChannel', channel.mockClear())
  vi.stubGlobal('window', {
    api: {},
    addEventListener: subscribe.mockClear(),
    BroadcastChannel: channel
  })
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('localStorage', {
    getItem: read.mockClear(),
    setItem: write.mockClear(),
    removeItem: () => {
      disk = '[]'
    }
  })
})
afterEach(() => {
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  registry.clearStructuredLaunchStateStoreForTests()
  launches.resetStructuredAgentLaunchPersistenceForTests()
  setFrameDrawnServerWorkspaces(ENV, new Set())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([true, false])('merges writes from two warm windows (locks %s)', async (locked) => {
  const request = vi.fn(locks.request)
  if (locked) {
    vi.stubGlobal('navigator', { locks: { request } })
  }
  const a = createSimulatorTabStorage()
  const b = createSimulatorTabStorage()
  const other = `${ENV}\0other`
  a.get(bucket)
  b.get(other)
  a.set(bucket, 'a', true)
  b.update(other, [['b', true]])
  expect(request).toHaveBeenCalledTimes(locked ? 2 : 0)
  expect(write).toHaveBeenCalledTimes(locked ? 0 : 2)
  await Promise.resolve()
  expect(JSON.parse(disk)).toEqual([
    [ENV, WT, ['a']],
    [ENV, 'other', ['b']]
  ])
  b.set(bucket, 'shared', true)
  await Promise.resolve()
  a.set(bucket, 'a', false)
  await Promise.resolve()
  expect(JSON.parse(disk)).toEqual([
    [ENV, WT, ['shared']],
    [ENV, 'other', ['b']]
  ])
})

it.each(['quota', 'lock'])('drops only unsaved pairs on %s failure', async (mode) => {
  const fresh = Array.from({ length: 1000 }, (_, i) => String(i))
  disk = JSON.stringify([[ENV, WT, ['removed', 'other']]])
  if (mode === 'lock') {
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('lock')) } })
  } else {
    vi.stubGlobal('localStorage', { getItem: read, setItem: quota })
  }
  const peer = createSimulatorTabStorage()
  peer.update(bucket, [
    ['removed', false],
    ['live', true]
  ])
  for (const id of fresh) {
    peer.set(bucket, id, true)
    await Promise.resolve()
    peer.set(bucket, id, false)
    await Promise.resolve()
  }
  expect(peer.get(bucket)).toEqual(new Set(['other', 'live']))
  // Reusing all fresh ids on disk exposes any stale deletion when the next write merges.
  disk = JSON.stringify([[ENV, WT, ['removed', ...fresh]]])
  vi.stubGlobal('navigator', { locks })
  vi.stubGlobal('localStorage', { getItem: read, setItem: write })
  peer.set(bucket, 'retry', true)
  await Promise.resolve()
  expect(createSimulatorTabStorage().get(bucket)).toEqual(new Set([...fresh, 'live', 'retry']))
})

it.each([750, 7500])('keeps nine active peers idle when one of %i buckets changes', (n) => {
  disk = JSON.stringify(Array.from({ length: n }, (_, i) => [ENV, String(i), [String(i)]]))
  const peers = Array.from({ length: 9 }, (_, i) => {
    const cache = createSimulatorTabStorage()
    const lookup = () => cache.get(`${ENV}\0${i}`, true)
    expect(lookup()).toEqual(new Set([String(i)]))
    return lookup
  })
  const writer = createSimulatorTabStorage()
  const parse = vi.spyOn(JSON, 'parse')
  for (const present of [true, false]) {
    writer.set(`${ENV}\0${n - 1}`, 'new', present)
    read.mockClear()
    parse.mockClear()
    peers.forEach((lookup, i) => expect(lookup()).toEqual(new Set([String(i)])))
    expect(read).not.toHaveBeenCalled()
    expect(parse).not.toHaveBeenCalled()
  }
  expect(channel).not.toHaveBeenCalled()
  expect(subscribe).not.toHaveBeenCalled()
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
  const chatOnly = { ...state, unifiedTabsByWorktree: { [WT]: indexed.slice(-2) } }
  tabs.reconcileDesktopCreatedServerTabs(chatOnly, ENV, WT, new Set(), false)
  expect(restricted(WT, 'chat')).toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(restricted(WT, '0')).toBe(false)
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  admit()
  expect(restricted(WT, '0')).toBe(true)
  expect(read).not.toHaveBeenCalled()
  tabs.reconcileDesktopCreatedServerTabs(state, ENV, WT, new Set(ids), false)
  expect(restricted(WT, '0')).toBe(false)
  expect(channel).not.toHaveBeenCalled()
  expect(subscribe.mock.calls.some(([name]) => name === 'storage')).toBe(false)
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
