// PR #70587: first-frame retention must not rescan rows, storage or unrelated streams per tab.
import { afterEach, expect, it, vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import * as launches from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import {
  notifyStructuredLaunchListeners,
  clearStructuredLaunchStateStoreForTests
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { useAppStore } from '@/store/index'
import { createTestStore } from '@/store/testing/app-store-test-fixture'
import * as tabs from '@/store/workspace-layout/frames/desktop-created-server-tabs'
import { isDesktopCreatedTabInFrameDrawnServerWorkspace as restricted } from '@/store/workspace-layout/frames/frame-drawn-desktop-created-tabs'
import { createSimulatorTabStorage } from '@/store/workspace-layout/frames/simulator-tab-storage'
import { setFrameDrawnServerWorkspaces } from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { onDrawnTabsRedraw } from '../intents/layout-owner-drawn-tab-holds'
import {
  beginMirrorBrowserCreate,
  provideServerLayoutApplyRoutes
} from './server-layout-apply-routes'
import { ENV, WT } from './testing/server-layout-frames.test-fixture'
import { pendingChatLaunch } from './testing/server-layout-provisional-tabs.test-fixture'

vi.mock('../../web-session-tabs-sync/workspace-selection/mirrored-workspace-owner', () => ({
  mirroredRuntimeEnvironmentIdForWorkspace: () => ENV
}))
const host = toRuntimeExecutionHostId(ENV)
const target = Object.assign(new EventTarget(), { api: {} })
const key = 'orca.desktop-created-server-tabs.v1'
const invalidate = () => target.dispatchEvent(Object.assign(new Event('storage'), { key }))
afterEach(() => {
  clearStructuredLaunchStateStoreForTests()
  launches.resetStructuredAgentLaunchPersistenceForTests()
  setFrameDrawnServerWorkspaces(ENV, new Set())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('merges two stale window caches and keeps quota-failed additions and deletions', async () => {
  let disk = '[]'
  const write = vi.fn((_s: string, v: string) => {
    disk = v
  })
  vi.stubGlobal('window', target)
  vi.stubGlobal('navigator', {
    locks: { request: (_: string, flush: () => void) => Promise.resolve().then(flush) }
  })
  vi.stubGlobal('localStorage', { getItem: () => disk, setItem: write })
  const a = createSimulatorTabStorage(),
    b = createSimulatorTabStorage()
  const bucket = `${ENV}\0${WT}`
  a.set(bucket, 'a', true)
  b.set(bucket, 'b', true)
  await Promise.resolve()
  invalidate()
  expect(a.get(bucket)).toEqual(new Set(['a', 'b']))
  write.mockImplementationOnce(() => {
    throw new Error('quota')
  })
  a.set(bucket, 'a', false)
  a.set(bucket, 'c', true)
  await Promise.resolve()
  invalidate()
  expect(a.get(bucket)).toEqual(new Set(['b', 'c']))
  a.set(bucket, 'd', true)
  await Promise.resolve()
  invalidate()
  expect(b.get(bucket)).toEqual(new Set(['b', 'c', 'd']))
})

it.each([100, 1000])(
  'indexes %i rows once and batches only changed Simulator receipts',
  async (n) => {
    vi.stubGlobal('window', target)
    vi.stubGlobal('navigator', {})
    const store = createTestStore()
    store
      .getState()
      .createUnifiedTab(WT, 'simulator', { id: 'sim', label: 'Simulator', executionHostId: host })
    const base = store.getState().unifiedTabsByWorktree[WT]![0]!
    const rows = Array.from({ length: n }, (_, i) => ({
      ...base,
      id: String(i),
      entityId: String(i)
    }))
    let visits = 0
    const indexed = new Proxy(
      [
        ...rows,
        { ...base, id: 'chat', contentType: 'agent-session' as const },
        { ...base, id: 'browser', contentType: 'browser' as const }
      ],
      {
        get(array, k) {
          if (typeof k === 'string' && /^\d+$/.test(k)) {
            visits++
          }
          return Reflect.get(array, k)
        }
      }
    )
    const state = { ...store.getState(), unifiedTabsByWorktree: { [WT]: indexed } }
    vi.spyOn(useAppStore, 'getState').mockReturnValue(state)
    let disk = JSON.stringify([[ENV, WT, ['chat', 'browser']]])
    const read = vi.fn((name: string) => (name === key ? disk : null))
    const write = vi.fn((_name: string, value: string) => {
      disk = value
    })
    vi.stubGlobal('localStorage', { getItem: read, setItem: write })
    invalidate()
    const holds = tabs.desktopCreatedServerTabHolds(ENV, () => state)
    expect(['chat', 'browser'].map((id) => holds.isTabHeld(WT, id))).toEqual([false, false])
    const admit = () => tabs.reconcileDesktopCreatedServerTabs(state, ENV, WT, new Set(), true)
    admit()
    await Promise.resolve()
    expect(write).toHaveBeenCalledTimes(1)
    read.mockClear()
    admit()
    expect(rows.every((row) => holds.isTabHeld(WT, row.id))).toBe(true)
    await Promise.resolve()
    expect(visits).toBe(3 * (n + 2))
    expect(read).not.toHaveBeenCalled()
    expect(write).toHaveBeenCalledTimes(1)
    setFrameDrawnServerWorkspaces(ENV, new Set([WT]))
    expect(restricted(WT, '0')).toBe(true)
    disk = '[]'
    invalidate()
    expect(restricted(WT, '0')).toBe(false)
  }
)

it.each([100, 1000])('never enumerates %i tombstones or cleans unrelated launches', (n) => {
  vi.stubGlobal('window', target)
  const store = createTestStore()
  const values = Array.from({ length: n }, (_, i) => ({
    sessionId: String(i),
    executionHostId: host,
    cancelledAt: Date.now()
  }))
  vi.stubGlobal('localStorage', {
    getItem: (s: string) => (s.includes('CancelledSessions') ? JSON.stringify(values) : null),
    setItem: vi.fn(),
    removeItem: vi.fn()
  })
  const scan = vi.spyOn(launches, 'readStructuredAgentLaunchCancellationTombstoneSessionIds')
  const own = tabs.desktopCreatedServerTabHolds(ENV, store.getState)
  expect(values.every((row) => own.isTabHeld(WT, row.sessionId))).toBe(true)
  expect(tabs.desktopCreatedServerTabHolds('other', store.getState).isTabHeld(WT, '1')).toBe(false)
  expect(own.isTabHeld(WT, 'missing')).toBe(false)
  expect(scan).not.toHaveBeenCalled()
  const forget = vi.spyOn(tabs, 'forgetDesktopCreatedServerTabsOf')
  pendingChatLaunch('failed').callers.outcome = 'failed'
  notifyStructuredLaunchListeners('failed')
  expect(forget).toHaveBeenCalledTimes(1)
  forget.mockClear()
  pendingChatLaunch('other')
  notifyStructuredLaunchListeners('other')
  notifyStructuredLaunchListeners('failed')
  expect(forget).not.toHaveBeenCalled()
})

it.each([1, 10])('wakes just the last release’s workspace among %i streams', (n) => {
  const calls: string[][] = []
  const redraw = vi.fn()
  const stop = onDrawnTabsRedraw(redraw)
  const stops = Array.from({ length: n }, (_, i) =>
    provideServerLayoutApplyRoutes(
      String(i),
      () => null,
      (w) => calls.push([String(i), w])
    )
  )
  expect(beginMirrorBrowserCreate('legacy', WT, 'a')).toBeUndefined()
  const first = beginMirrorBrowserCreate('0', WT, 'a')
  const last = beginMirrorBrowserCreate('0', WT, 'b')
  first?.()
  expect(calls).toEqual([])
  last?.()
  expect(calls).toEqual([['0', WT]])
  expect(redraw).not.toHaveBeenCalled()
  stop()
  stops.forEach((dispose) => dispose())
})
