// PR #70587: first-frame retention must not rescan rows, storage or unrelated launches per tab.
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import * as launches from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import * as registry from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { workspaceIdentityOf } from '../../../../../shared/window-ownership/window-claims'
import { useAppStore } from '@/store/index'
import { createTestStore } from '@/store/testing/app-store-test-fixture'
import * as tabs from '@/store/workspace-layout/frames/provisional-chat-tabs'
import { isDesktopCreatedTabInFrameDrawnServerWorkspace as restricted } from '@/store/workspace-layout/frames/frame-drawn-desktop-created-tabs'
import { setFrameDrawnServerWorkspaces } from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { makeUnifiedTab } from '@/store/slices/tabs/tab-group.test-fixture'
import { ENV, WT } from './testing/server-layout-frames.test-fixture'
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

it.each([100, 1000])('indexes %i Chat rows once and keeps provisional holds in memory', (n) => {
  const store = createTestStore()
  const base = makeUnifiedTab({
    id: 'stale',
    groupId: 'g',
    worktreeId: WT,
    contentType: 'agent-session',
    executionHostId: host
  })
  const ids = Array.from({ length: n }, (_, i) => String(i))
  const rows = ids.map((id) => ({ ...base, id, entityId: `session-${id}` }))
  let visits = 0
  const mixed = [...rows, base]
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
  const holds = tabs.provisionalChatHolds(ENV, () => state)
  expect(holds.isTabHeld(WT, 'stale')).toBe(false)
  const admit = () => tabs.reconcileProvisionalChatTabs(state, ENV, WT, new Set(), true)
  read.mockClear()
  write.mockClear()
  for (const id of ids) {
    tabs.noteProvisionalChatTab(ENV, WT, id)
  }
  admit()
  admit()
  expect(rows.every((row) => holds.isTabHeld(WT, row.id))).toBe(true)
  expect(rows.every((row) => holds.isTabHeld(WT, row.entityId))).toBe(true)
  expect(visits).toBe(3 * (n + 1))
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  setFrameDrawnServerWorkspaces(ENV, new Set([WT]))
  expect(restricted(WT, '0')).toBe(true)
  const ownerByWorkspace = { [workspaceIdentityOf(host, WT)]: 'elsewhere' }
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace })
  expect(restricted(WT, '0')).toBe(false)
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  admit()
  expect(restricted(WT, '0')).toBe(true)
  expect(read).not.toHaveBeenCalled()
  tabs.forgetProvisionalChatTabs(WT, host, '0')
  expect(restricted(WT, '0')).toBe(false)
  tabs.reconcileProvisionalChatTabs(state, ENV, WT, new Set(rows.map((row) => row.entityId)), false)
  expect(ids.some((id) => tabs.hasProvisionalChatTab(ENV, WT, id))).toBe(false)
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
  const own = tabs.provisionalChatHolds(ENV, store.getState)
  expect(values.every((row) => own.isTabHeld(WT, row.sessionId))).toBe(true)
  expect(tabs.provisionalChatHolds('other', store.getState).isTabHeld(WT, '1')).toBe(false)
  expect(own.isTabHeld(WT, 'missing')).toBe(false)
  expect(scan).not.toHaveBeenCalled()
  const forget = vi.spyOn(tabs, 'forgetProvisionalChatTabs')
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
  const held = tabs.provisionalChatHolds(ENV, () => state)
  expect(
    rows.some((row) => held.isTabHeld(WT, row.id) || held.keepsInMainGroups?.(WT, row.id))
  ).toBe(false)
  expect(scans).not.toHaveBeenCalled()
  tabIds.push(id)
  tabs.noteProvisionalChatTab(ENV, WT, id)
  expect(held.isTabHeld(WT, id)).toBe(false)
  expect(scans).toHaveBeenCalledWith(id)
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  expect(held.isTabHeld(WT, id)).toBe(true)
  tabs.forgetProvisionalChatTabs(WT, host, id)
})
