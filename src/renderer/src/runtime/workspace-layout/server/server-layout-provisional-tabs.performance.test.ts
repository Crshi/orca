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
import { setFrameDrawnServerWorkspaces } from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import * as runtime from '../frames/runtime-layout-client'
import { makeUnifiedTab } from '@/store/slices/tabs/tab-group.test-fixture'
import {
  ENV,
  WT,
  createFakeLayoutStreams,
  createServerHarness,
  CAPABLE,
  SERVER_LAYOUT,
  settle
} from './testing/server-layout-frames.test-fixture'
import { pendingChatLaunch } from './testing/server-layout-provisional-tabs.test-fixture'

vi.mock('../../web-session-tabs-sync/workspace-selection/mirrored-workspace-owner', () => ({
  mirroredRuntimeEnvironmentIdForWorkspace: () => ENV
}))
const host = toRuntimeExecutionHostId(ENV)
const read = vi.fn<(name: string) => string | null>()
const write = vi.fn()
beforeEach(() => {
  vi.stubGlobal('window', { api: {} })
  vi.stubGlobal('localStorage', {
    getItem: read.mockReset().mockReturnValue(null),
    setItem: write.mockClear(),
    removeItem: vi.fn()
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

vi.mock('../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspaces', () => ({
  resyncMirroredServerWorkspace: async () => {}
}))
vi.mock('../../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: async () => ({ ok: true }) }))

it.each([9, 90])(
  'skips admission and row reads for %i cloned paired splits on an unrelated reorder',
  async (n) => {
    const streams = createFakeLayoutStreams()
    vi.spyOn(runtime, 'subscribeRuntimeLayout').mockImplementation(streams.subscribe)
    const harness = createServerHarness({ owners: new Map() })
    const store = createTestStore()
    const keys = Array.from({ length: n }, (_, i) => WT + i)
    const local = workspaceIdentityOf('local', 'unrelated')
    const splitByWorkspace = Object.fromEntries(
      [...keys.map((key) => workspaceIdentityOf(host, key)), local].map((identity) => [
        identity,
        [{ windowKey: 'peer', tabIds: Array.from({ length: 100 }, (_, i) => String(i)) }]
      ])
    )
    setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {}, splitByWorkspace })
    harness.setServers(store, [CAPABLE])
    harness.install(store)
    try {
      streams.send(streams.openTo(ENV), {
        type: 'snapshot',
        seq: 1,
        epoch: 'main-epoch',
        workspaces: keys.map((key) => ({ key, layout: { ...SERVER_LAYOUT, worktreeId: key } }))
      })
      await settle()
      let visits = 0
      const rows = Object.fromEntries(
        keys.map((worktreeId) => [
          worktreeId,
          new Proxy(
            Array.from({ length: 100 }, (_, i) =>
              makeUnifiedTab({
                worktreeId,
                id: String(i),
                groupId: 'g',
                executionHostId: host,
                contentType: i === 0 ? 'simulator' : 'terminal'
              })
            ),
            {
              get(array, k) {
                if (typeof k === 'string' && /^\d+$/.test(k)) {
                  visits++
                }
                return Reflect.get(array, k)
              }
            }
          )
        ])
      )
      store.setState({ unifiedTabsByWorktree: rows })
      const reconcile = vi.spyOn(tabs, 'reconcileDesktopCreatedServerTabs')
      const clone = structuredClone(splitByWorkspace)
      clone[local]![0]!.tabIds.reverse()
      visits = 0
      setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {}, splitByWorkspace: clone })
      expect(reconcile).not.toHaveBeenCalled()
      expect(visits).toBe(0)
      const key = keys[0]!
      const reordered = structuredClone(clone)
      reordered[workspaceIdentityOf(host, key)]![0]!.tabIds.reverse()
      reordered[workspaceIdentityOf(host, keys[1]!)]![0]!.windowKey = 'another-peer'
      setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {}, splitByWorkspace: reordered })
      expect(reconcile).not.toHaveBeenCalled()
      expect(visits).toBe(0)
      const transfer = structuredClone(clone)
      transfer[workspaceIdentityOf(host, key)]![0]!.tabIds.shift()
      setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {}, splitByWorkspace: transfer })
      expect(reconcile).toHaveBeenCalledTimes(1)
      expect(tabs.hasDesktopCreatedServerTab(ENV, key, '0')).toBe(true)
    } finally {
      harness.uninstallAll()
      tabs.forgetDesktopCreatedServerTabsOf(keys[0]!, host)
    }
  }
)

it.each([750, 7500])('retires %i Simulator holds without sharing storage with nine peers', (n) => {
  const store = createTestStore()
  store
    .getState()
    .createUnifiedTab(WT, 'simulator', { id: 'sim', label: 'Simulator', executionHostId: host })
  const base = store.getState().unifiedTabsByWorktree[WT]![0]!
  const keys = Array.from({ length: n }, (_, i) => String(i))
  const rows = Object.fromEntries(keys.map((worktreeId) => [worktreeId, [{ ...base, worktreeId }]]))
  const state = { ...store.getState(), unifiedTabsByWorktree: rows }
  const peers = keys.slice(0, 9)
  const ownerByWorkspace = Object.fromEntries(
    peers.map((key) => [workspaceIdentityOf(host, key), key])
  )
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace })
  const holds = tabs.desktopCreatedServerTabHolds(ENV, () => state)
  const absent = new Set<string>()
  const listed = new Set(['sim'])
  read.mockClear()
  write.mockClear()
  const local = keys.slice(peers.length)
  const selectPeer = (windowKey: string) =>
    vi.stubGlobal('window', { api: { ownership: { windowKey } } })
  for (const key of peers) {
    selectPeer(key)
    tabs.reconcileDesktopCreatedServerTabs(state, ENV, key, absent, true)
  }
  vi.stubGlobal('window', { api: {} })
  for (const key of local) {
    tabs.reconcileDesktopCreatedServerTabs(state, ENV, key, absent, true)
  }
  expect(keys.every((key) => tabs.hasDesktopCreatedServerTab(ENV, key, 'sim'))).toBe(true)
  for (const key of [...local, ...peers]) {
    if (peers.includes(key)) {
      selectPeer(key)
      expect(holds.keepsInMainGroups?.(key, 'sim')).toBe(true)
    }
    switch (Number(key) % 3) {
      case 0:
        tabs.forgetDesktopCreatedServerTabsOf(key, host, 'sim')
        break
      case 1:
        tabs.reconcileDesktopCreatedServerTabs(state, ENV, key, listed, false)
        break
      default:
        tabs.forgetDesktopCreatedServerTabsOf(key, host)
    }
  }
  expect(keys.some((key) => tabs.hasDesktopCreatedServerTab(ENV, key, 'sim'))).toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
})

it.each([100, 1000])('indexes %i rows without persisting Simulator holds', (n) => {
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
  const holds = tabs.desktopCreatedServerTabHolds(ENV, () => state)
  expect(['chat', 'browser'].map((id) => holds.isTabHeld(WT, id))).toEqual([false, false])
  const admit = () => tabs.reconcileDesktopCreatedServerTabs(state, ENV, WT, new Set(), true)
  read.mockClear()
  write.mockClear()
  admit()
  admit()
  expect(rows.every((row) => holds.isTabHeld(WT, row.id))).toBe(true)
  expect(visits).toBe(3 * (n + 2))
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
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
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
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
