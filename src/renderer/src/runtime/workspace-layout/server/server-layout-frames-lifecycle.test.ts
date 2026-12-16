import { beginLayoutFramePositions, endLayoutFramePositions } from '../frames/layout-frame-position'
import {
  hasDesktopCreatedServerTab,
  desktopCreatedServerTabHolds,
  forgetDesktopCreatedServerTabsOf,
  noteDesktopCreatedServerTab
} from '@/store/workspace-layout/frames/desktop-created-server-tabs'
import {
  recordUnlistedCreatedChat,
  forgetUnlistedCreatedChat
} from '@/lib/agent-session/launch/pane/structured-agent-session-unlisted-created-chats'
import { createStructuredLaunchCallerGroup } from '@/lib/agent-session/launch/structured-agent-session-launch-callers'
import {
  clearStructuredLaunchStateStoreForTests,
  notifyStructuredLaunchListeners
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { resetStructuredAgentLaunchPersistenceForTests } from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { toRemoteRuntimePtyId } from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import { workspaceIdentityOf } from '../../../../../shared/window-ownership/window-claims'

import { toWebTerminalSurfaceTabId } from '../../../../../shared/workspace-layout/terminal-surface-id'
import { paneKeyOf } from '../../../../../shared/workspace-layout/workspace-layout-model'
import type {
  PublishedTab,
  PublishedWorkspaceLayout
} from '../../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import {
  isFrameDrawnServerWorkspace,
  isPureClientPartitionFrozenHost,
  setFrameDrawnServerWorkspaces,
  setPureClientServerEnvironment
} from '../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { resetMirroredTerminalHandlesForTests } from '../../web-session-tabs-sync/terminal-handles/mirrored-terminal-handle-index'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { layoutFrameSourceHolds } from '../frames/layout-frame-source-holds'
import { createTestStore } from '../../../store/testing/app-store-test-fixture'
import { mainLayoutFrameSender } from '../testing/main-loaded-layout-frames.test-fixture'
import {
  chat,
  pendingChatLaunch,
  startProvisionalFrames,
  mirrorBrowserRequests
} from './testing/server-layout-provisional-tabs.test-fixture'
import {
  CAPABLE,
  createFakeLayoutStreams,
  createServerHarness,
  ENV,
  HOST_GROUP,
  LEAF_ID,
  mirrorSnapshot,
  NOW,
  SECOND_LEAF_ID,
  senderSnapshot,
  SERVER_LAYOUT,
  serverLayout,
  serverTerminalTab,
  sessionTabs,
  settle,
  surface,
  WT
} from './testing/server-layout-frames.test-fixture'

type LifecycleMocks = {
  streams: ReturnType<typeof createFakeLayoutStreams> | null
  owners: Map<string, string>
  rpcCalls: { method: string; params: unknown }[]
  resyncCalls: { environmentId: string; worktreeId: string }[]
  pendingApplyResolve: ((result: unknown) => void) | null
  deferLayoutApply: boolean
}

const mocks = vi.hoisted((): LifecycleMocks => ({
  streams: null,
  owners: new Map(),
  rpcCalls: [],
  resyncCalls: [],
  pendingApplyResolve: null,
  deferLayoutApply: false
}))

vi.mock('../frames/runtime-layout-client', () => ({
  subscribeRuntimeLayout: (
    ...args: Parameters<ReturnType<typeof createFakeLayoutStreams>['subscribe']>
  ) => mocks.streams!.subscribe(...args)
}))

vi.mock('../../web-session-tabs-sync/workspace-selection/mirrored-workspace-owner', () => ({
  mirroredRuntimeEnvironmentIdForWorkspace: (_state: unknown, key: string | null | undefined) =>
    key ? (mocks.owners.get(key) ?? null) : null
}))

vi.mock('../../web-session-tabs-sync/frame-drawn/frame-drawn-server-workspaces', () => ({
  resyncMirroredServerWorkspace: async (environmentId: string, worktreeId: string) => {
    mocks.resyncCalls.push({ environmentId, worktreeId })
  }
}))

vi.mock('../../rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async (_target: unknown, method: string, params: unknown) => {
    mocks.rpcCalls.push({ method, params })
    if (method === 'layout.apply' && mocks.deferLayoutApply) {
      return await new Promise((resolve) => {
        mocks.pendingApplyResolve = resolve
      })
    }
    return { ok: true }
  }
}))

function layoutFor(worktreeId: string, tabs: PublishedTab[]): PublishedWorkspaceLayout {
  return {
    worktreeId,
    groups:
      tabs.length > 0 ? [{ id: `${HOST_GROUP}:${worktreeId}`, tabIds: tabs.map((t) => t.id) }] : [],
    ...(tabs.length > 0
      ? { groupLayout: { type: 'leaf' as const, groupId: `${HOST_GROUP}:${worktreeId}` } }
      : {}),
    tabs,
    editorFiles: [],
    browserTabs: []
  }
}

describe('paired server layout frames lifecycle (C3/C4 edge cases)', () => {
  const harness = createServerHarness(mocks)

  beforeEach(() => {
    vi.stubGlobal('window', { api: {} })
    mocks.streams = createFakeLayoutStreams()
    mocks.owners.clear()
    mocks.rpcCalls.length = 0
    mocks.resyncCalls.length = 0
    setFrameDrawnServerWorkspaces(ENV, new Set())
    setPureClientServerEnvironment(ENV, null)
    resetMirroredTerminalHandlesForTests()
  })

  afterEach(() => {
    harness.uninstallAll()
    setFrameDrawnServerWorkspaces(ENV, new Set())
    setPureClientServerEnvironment(ENV, null)
    resetMirroredTerminalHandlesForTests()
    vi.unstubAllGlobals()
  })

  it('draws a CLI terminal created on an unopened workspace while disconnected after reconnect', async () => {
    const unopenedWs = 'repo::/unopened-worktree'
    const store = harness.mirroredStore()
    mocks.owners.set(unopenedWs, ENV)
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const initialStream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    mocks.streams!.send(initialStream, senderSnapshot(sender, { [WT]: SERVER_LAYOUT }, 1))
    await settle()
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(true)

    // Disconnect the paired desktop from the server.
    initialStream.onStatus({ state: 'lost' })
    harness.setServers(store, [{ ...CAPABLE, disconnected: true }])
    await settle()
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)

    // While disconnected, the server creates a CLI terminal in the unopened workspace.
    const cliTab = serverTerminalTab(
      'host-cli-offline',
      SECOND_LEAF_ID,
      'server-pty-cli',
      NOW + 10,
      'handle-cli-offline'
    )
    const offlineLayout = layoutFor(unopenedWs, [cliTab])

    // Reconnect on a new stream; snapshot carries both workspaces.
    harness.setServers(store, [{ ...CAPABLE, runtimeId: 'runtime-2', disconnected: false }])
    const reconnected = mocks.streams!.openTo(ENV)
    const reconnectSender = mainLayoutFrameSender()
    mocks.streams!.send(
      reconnected,
      senderSnapshot(reconnectSender, { [WT]: SERVER_LAYOUT, [unopenedWs]: offlineLayout }, 1)
    )
    await settle()

    const webCliTabId = toWebTerminalSurfaceTabId('host-cli-offline')
    expect(isFrameDrawnServerWorkspace(ENV, unopenedWs)).toBe(true)
    expect((store.getState().tabsByWorktree[unopenedWs] ?? []).map((t) => t.id)).toEqual([
      webCliTabId
    ])
    expect(store.getState().terminalLayoutsByTabId[webCliTabId]?.ptyIdsByLeafId).toEqual({
      [SECOND_LEAF_ID]: toRemoteRuntimePtyId('handle-cli-offline', ENV)
    })
  })

  it('clears pane start state and tab records when the server closes a tab mid-start', async () => {
    const store = harness.mirroredStore()
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    const startingTab: PublishedTab = {
      ...serverTerminalTab('host-starting', SECOND_LEAF_ID, null, NOW + 5),
      terminal: {
        root: { type: 'leaf', leafId: SECOND_LEAF_ID },
        panes: [{ leafId: SECOND_LEAF_ID, status: 'starting' }],
        defaultTitle: 'Terminal 2'
      }
    }
    mocks.streams!.send(
      stream,
      senderSnapshot(
        sender,
        {
          [WT]: serverLayout([
            serverTerminalTab('host-tab-1', LEAF_ID, 'server-pty-1'),
            startingTab
          ])
        },
        1
      )
    )
    await settle()

    const webStartingId = toWebTerminalSurfaceTabId('host-starting')
    const startingPaneKey = paneKeyOf(webStartingId, SECOND_LEAF_ID)
    expect(store.getState().terminalPaneStartsByPaneKey[startingPaneKey]).toEqual({
      status: 'starting'
    })

    // Server closes the tab before its PTY ever binds.
    mocks.streams!.send(stream, sender.records(WT, SERVER_LAYOUT, 2))
    await settle()

    expect((store.getState().tabsByWorktree[WT] ?? []).map((t) => t.id)).toEqual([
      toWebTerminalSurfaceTabId('host-tab-1')
    ])
    expect(store.getState().terminalLayoutsByTabId[webStartingId]).toBeUndefined()
    expect(store.getState().ptyIdsByTabId[webStartingId]).toBeUndefined()
    expect(store.getState().terminalPaneStartsByPaneKey[startingPaneKey]).toBeUndefined()
  })

  it('drops tabs and bindings when a workspace is removed from the server stream', async () => {
    const store = harness.mirroredStore()
    const webTabId = toWebTerminalSurfaceTabId('host-tab-1')
    store.setState({
      ptyIdsByTabId: { [webTabId]: [toRemoteRuntimePtyId('terminal-1', ENV)] },
      localOnlyScrollbackByTabId: { [webTabId]: { [LEAF_ID]: 'output before remove' } }
    })
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    mocks.streams!.send(stream, senderSnapshot(sender, { [WT]: SERVER_LAYOUT }, 1))
    await settle()

    mocks.streams!.send(stream, { type: 'removed', key: WT })
    await settle()

    expect(store.getState().tabsByWorktree[WT] ?? []).toEqual([])
    expect(store.getState().terminalLayoutsByTabId[webTabId]).toBeUndefined()
    expect(store.getState().ptyIdsByTabId[webTabId]).toBeUndefined()
    expect(store.getState().localOnlyScrollbackByTabId[webTabId]).toBeUndefined()
    // The server took it away: nothing returns to the mirror.
    expect(mocks.resyncCalls).toEqual([])
  })

  it('leaves a removed workspace that another owner now shows untouched', async () => {
    const store = harness.mirroredStore()
    const webTabId = toWebTerminalSurfaceTabId('host-tab-1')
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    mocks.streams!.send(stream, senderSnapshot(sender, { [WT]: SERVER_LAYOUT }, 1))
    await settle()
    expect((store.getState().tabsByWorktree[WT] ?? []).map((t) => t.id)).toEqual([webTabId])

    mocks.owners.set(WT, 'another-env')
    mocks.streams!.send(stream, { type: 'removed', key: WT })
    await settle()

    expect((store.getState().tabsByWorktree[WT] ?? []).map((t) => t.id)).toEqual([webTabId])
  })

  // A replacement stream inherits the workspaces its predecessor drew; it holds none of them until its snapshot.
  async function replacedStream(store: ReturnType<typeof harness.mirroredStore>) {
    harness.setServers(store, [CAPABLE])
    harness.install(store)
    const first = mocks.streams!.openTo(ENV)
    mocks.streams!.send(first, senderSnapshot(mainLayoutFrameSender(), { [WT]: SERVER_LAYOUT }, 1))
    await settle()
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(true)
    harness.setServers(store, [{ ...CAPABLE, runtimeId: 'runtime-2', pairingRevision: 2 }])
    await settle()
    mocks.resyncCalls.length = 0
    return mocks.streams!.openTo(ENV)
  }

  it('returns inherited workspaces to the mirror when a replacement stream stops before its snapshot', async () => {
    const store = harness.mirroredStore()
    const replacement = await replacedStream(store)

    replacement.onStatus({ state: 'refused', code: 'forbidden' })
    await settle()

    expect(mocks.resyncCalls).toEqual([{ environmentId: ENV, worktreeId: WT }])
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
  })

  it("returns an inherited workspace to the mirror when the replacement stream's snapshot omits it", async () => {
    const store = harness.mirroredStore()
    const replacement = await replacedStream(store)

    mocks.streams!.send(replacement, senderSnapshot(mainLayoutFrameSender(), {}, 1))
    await settle()

    expect(mocks.resyncCalls).toEqual([{ environmentId: ENV, worktreeId: WT }])
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
  })

  it('rebinds cleanly when the server closes and recreates a tab with the same id across separate frames', async () => {
    const store = harness.mirroredStore()
    const webTabId = toWebTerminalSurfaceTabId('host-tab-1')
    store.setState({
      ptyIdsByTabId: { [webTabId]: [toRemoteRuntimePtyId('terminal-1', ENV)] },
      localOnlyScrollbackByTabId: { [webTabId]: { [LEAF_ID]: 'old output' } }
    })
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    mocks.streams!.send(stream, senderSnapshot(sender, { [WT]: SERVER_LAYOUT }, 1))
    await settle()

    // Frame 1: server closes host-tab-1.
    mocks.streams!.send(stream, sender.records(WT, serverLayout([]), 2))
    await settle()
    expect(store.getState().tabsByWorktree[WT] ?? []).toEqual([])
    expect(store.getState().ptyIdsByTabId[webTabId]).toBeUndefined()
    expect(store.getState().localOnlyScrollbackByTabId[webTabId]).toBeUndefined()

    // Frame 2: server recreates host-tab-1 with a new leaf and new PTY handle.
    const recreated = serverLayout([
      serverTerminalTab('host-tab-1', SECOND_LEAF_ID, 'server-pty-2', NOW + 100, 'terminal-2')
    ])
    mocks.streams!.send(stream, sender.records(WT, recreated, 3))
    await settle()

    expect((store.getState().tabsByWorktree[WT] ?? []).map((t) => t.id)).toEqual([webTabId])
    expect(store.getState().terminalLayoutsByTabId[webTabId]?.ptyIdsByLeafId).toEqual({
      [SECOND_LEAF_ID]: toRemoteRuntimePtyId('terminal-2', ENV)
    })
    expect(store.getState().ptyIdsByTabId[webTabId] ?? []).not.toContain(
      toRemoteRuntimePtyId('terminal-1', ENV)
    )
    expect(store.getState().localOnlyScrollbackByTabId[webTabId]).toBeUndefined()
  })

  it('drops stale binding and scrollback when the server closes and recreates the same tab id while disconnected', async () => {
    const store = harness.mirroredStore()
    const webTabId = toWebTerminalSurfaceTabId('host-tab-1')
    const oldRemotePty = toRemoteRuntimePtyId('terminal-1', ENV)
    const newRemotePty = toRemoteRuntimePtyId('terminal-2', ENV)
    store.setState({
      ptyIdsByTabId: { [webTabId]: [oldRemotePty] },
      localOnlyScrollbackByTabId: { [webTabId]: { [LEAF_ID]: 'stale pre-disconnect output' } }
    })
    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const initialStream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()
    mocks.streams!.send(initialStream, senderSnapshot(sender, { [WT]: SERVER_LAYOUT }, 1))
    await settle()

    // Disconnect; while away, server closes host-tab-1 and recreates host-tab-1 with a new leaf/PTY.
    initialStream.onStatus({ state: 'lost' })
    harness.setServers(store, [{ ...CAPABLE, disconnected: true }])
    await settle()

    const recreated = serverLayout([
      serverTerminalTab('host-tab-1', SECOND_LEAF_ID, 'server-pty-2', NOW + 100, 'terminal-2')
    ])
    harness.setServers(store, [{ ...CAPABLE, runtimeId: 'runtime-2', disconnected: false }])
    const reconnected = mocks.streams!.openTo(ENV)
    const reconnectSender = mainLayoutFrameSender()
    mocks.streams!.send(reconnected, senderSnapshot(reconnectSender, { [WT]: recreated }, 1))
    await settle()

    expect(store.getState().terminalLayoutsByTabId[webTabId]?.ptyIdsByLeafId).toEqual({
      [SECOND_LEAF_ID]: newRemotePty
    })
    expect(store.getState().ptyIdsByTabId[webTabId] ?? []).not.toContain(oldRemotePty)
    expect(store.getState().localOnlyScrollbackByTabId[webTabId]?.[LEAF_ID]).toBeUndefined()
    expect(store.getState().tabsByWorktree[WT]?.find((t) => t.id === webTabId)?.ptyId).not.toBe(
      oldRemotePty
    )
  })

  it('keeps startup and single-workspace frame apply reasonable at 200 workspaces and starts nothing in unopened ones', async () => {
    const WORKSPACE_COUNT = 200
    const store = createTestStore()
    const layouts: Record<string, PublishedWorkspaceLayout> = {}

    for (let i = 0; i < WORKSPACE_COUNT; i += 1) {
      const ws = `repo::/ws-${i}`
      mocks.owners.set(ws, ENV)
      const tabA = serverTerminalTab(
        `host-tab-${i}-a`,
        `00000000-0000-4000-8000-${String(i * 2).padStart(12, '0')}`,
        `pty-${i}-a`,
        NOW + i
      )
      const tabB = serverTerminalTab(
        `host-tab-${i}-b`,
        `00000000-0000-4000-8000-${String(i * 2 + 1).padStart(12, '0')}`,
        `pty-${i}-b`,
        NOW + i + 1
      )
      layouts[ws] = layoutFor(ws, [tabA, tabB])
    }

    // Only workspace 0 has been visited; workspaces 1..199 are unopened.
    mirrorSnapshot(store, ENV, {
      ...sessionTabs(
        [surface('host-tab-0-a', '00000000-0000-4000-8000-000000000000', 'handle-0-a')],
        1
      ),
      worktree: 'repo::/ws-0'
    })
    store.setState({ activeWorktreeId: 'repo::/ws-0' })

    harness.setServers(store, [CAPABLE])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    const sender = mainLayoutFrameSender()

    const startupStart = performance.now()
    mocks.streams!.send(stream, senderSnapshot(sender, layouts, 1))
    await settle()
    const startupMs = performance.now() - startupStart

    // Steady-state single-workspace frame update in an unopened workspace.
    const targetWs = 'repo::/ws-199'
    const extraTab = serverTerminalTab(
      'host-tab-199-c',
      '00000000-0000-4000-8000-000000009999',
      'pty-199-c',
      NOW + 999
    )
    const updatedLayout = layoutFor(targetWs, [...layouts[targetWs]!.tabs, extraTab])
    const applyStart = performance.now()
    mocks.streams!.send(stream, sender.records(targetWs, updatedLayout, 2))
    await settle()
    const frameApplyMs = performance.now() - applyStart

    // Every unopened workspace has its tabs drawn, with zero live starts/spawns.
    const state = store.getState()
    expect((state.tabsByWorktree[targetWs] ?? []).map((t) => t.id)).toContain(
      toWebTerminalSurfaceTabId('host-tab-199-c')
    )
    for (let i = 1; i < WORKSPACE_COUNT; i += 1) {
      const ws = `repo::/ws-${i}`
      const tabs = state.tabsByWorktree[ws] ?? []
      expect(tabs.length).toBeGreaterThanOrEqual(2)
      for (const t of tabs) {
        expect(t.ptyId, `unopened workspace ${ws} tab ${t.id} must stay unbound`).toBeNull()
        expect(
          state.ptyIdsByTabId[t.id],
          `unopened workspace ${ws} tab ${t.id} must have no live PTY binding`
        ).toBeUndefined()
        expect(state.pendingStartupByTabId[t.id]).toBeUndefined()
      }
    }
    const unexpectedStartRpcs = mocks.rpcCalls.filter(
      (call) => call.method.startsWith('terminal.') || call.method.startsWith('session.tabs.create')
    )
    expect(unexpectedStartRpcs).toEqual([])

    // Guard against O(N^2) blowups in startup snapshot apply and single-workspace frame apply.
    expect(startupMs, `200-workspace startup took ${startupMs.toFixed(1)}ms`).toBeLessThan(2_000)
    expect(
      frameApplyMs,
      `single-workspace frame apply at 200 workspaces took ${frameApplyMs.toFixed(1)}ms`
    ).toBeLessThan(100)
  })

  it('uses desktop-main fanout, frame terminalHandles, viewId reports, no handBack on transient disconnect, and clean fallback on capability drop for layout.remoteClient.v1 servers', async () => {
    const store = harness.mirroredStore()
    harness.setServers(store, [{ ...CAPABLE, remoteClient: true }])
    harness.install(store)

    const stream = mocks.streams!.openTo(ENV)
    expect(stream.target).toEqual({ kind: 'local' })
    expect(stream.params).toEqual({ environmentId: ENV })

    const sender = mainLayoutFrameSender()
    const withHandle = serverLayout([
      {
        ...serverTerminalTab('host-tab-1', LEAF_ID, 'server-pty-1'),
        terminal: {
          root: { type: 'leaf', leafId: LEAF_ID },
          panes: [{ leafId: LEAF_ID, ptyId: 'server-pty-1', terminalHandle: 'frame-handle-1' }]
        }
      }
    ])
    mocks.streams!.send(stream, senderSnapshot(sender, { [WT]: withHandle }, 1))
    await settle()

    const webTabId = toWebTerminalSurfaceTabId('host-tab-1')
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(true)
    expect(store.getState().terminalLayoutsByTabId[webTabId]?.ptyIdsByLeafId).toEqual({
      [LEAF_ID]: toRemoteRuntimePtyId('frame-handle-1', ENV)
    })
    // Desktop-main fanned-out paired streams still treat frames as remote: bindsRows=true & hidesHosted='desktopOnly'.
    expect(store.getState().ptyIdsByTabId[webTabId]).toEqual([
      toRemoteRuntimePtyId('frame-handle-1', ENV)
    ])
    const holds = layoutFrameSourceHolds(
      {
        target: { kind: 'local' },
        subscribeParams: { environmentId: ENV },
        owns: () => () => true,
        draws: () => () => true
      },
      new Map()
    )
    expect(holds.bindsRows).toBe(true)
    expect(holds.hidesHosted).toBe('desktopOnly')

    // Brand-new empty workspaces owned by this window are NOT blocked (initial terminal seeder must still run),
    // while workspaces owned by another window ARE blocked from mirror resurrection.
    expect(isFrameDrawnServerWorkspace(ENV, 'wt-empty')).toBe(false)
    const popoutWsKey = workspaceIdentityOf(toRuntimeExecutionHostId(ENV), 'wt-popped-out')
    setWindowOwnershipSnapshot({
      claims: [],
      ownerByWorkspace: { [popoutWsKey]: 'win-popout' }
    })
    expect(isFrameDrawnServerWorkspace(ENV, 'wt-popped-out')).toBe(true)
    expect(isFrameDrawnServerWorkspace(ENV, 'wt-empty')).toBe(false)
    setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })

    // layout.reportView includes viewId (default 'main') and liveViewIds on refresh.
    const viewCalls = mocks.rpcCalls.filter((call) => call.method === 'layout.reportView')
    expect(viewCalls.length).toBeGreaterThan(0)
    expect(viewCalls[0]?.params).toMatchObject({
      viewId: 'main',
      refresh: true,
      liveViewIds: ['main']
    })

    // Transient disconnect does NOT call handBack() or resyncMirroredServerWorkspace.
    stream.onStatus({ state: 'lost' })
    await settle()
    expect(mocks.resyncCalls).toEqual([])
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(true)
    // Pure-client freeze stays active across transient disconnects, and lifts on downgrade.
    expect(isPureClientPartitionFrozenHost(toRuntimeExecutionHostId(ENV))).toBe(true)

    // Server downgrade (drops capabilities) closes stream, sends closed: true view cleanup, and returns to mirror.
    harness.setServers(store, [{ ...CAPABLE, capable: false, remoteClient: false }])
    await settle()
    expect(mocks.resyncCalls).toEqual([{ environmentId: ENV, worktreeId: WT }])
    expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
    expect(isPureClientPartitionFrozenHost(toRuntimeExecutionHostId(ENV))).toBe(false)
    expect(
      mocks.rpcCalls.some(
        (call) =>
          call.method === 'layout.reportView' &&
          typeof call.params === 'object' &&
          call.params !== null &&
          'closed' in call.params &&
          call.params.closed === true
      )
    ).toBe(true)
  })
  describe('first server frame', () => {
    const host = toRuntimeExecutionHostId(ENV)
    const setup = serverTerminalTab('setup', LEAF_ID, 'setup-pty')
    const setupId = toWebTerminalSurfaceTabId('setup')
    const c = chat()
    const pending = (id = c.id) =>
      [ENV, 'other'].filter((env) => hasDesktopCreatedServerTab(env, WT, id))
    const start = (install = true) => startProvisionalFrames(harness, mocks.streams!, c, install)
    afterEach(() => {
      forgetDesktopCreatedServerTabsOf(WT, host)
      forgetDesktopCreatedServerTabsOf(WT, toRuntimeExecutionHostId('other'))
      clearStructuredLaunchStateStoreForTests()
      resetStructuredAgentLaunchPersistenceForTests()
      forgetUnlistedCreatedChat(WT, c.entityId)
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it.each(['removed', 'handback'])(
      'clears provisional and Retry rows only on removal (%s)',
      async (mode) => {
        const { store, draw, snapshot, order, send } = start()
        const failure = pendingChatLaunch('D')
        draw(chat('D'))
        failure.callers.outcome = 'failed'
        notifyStructuredLaunchListeners('D')
        draw()
        snapshot(serverLayout([setup]))
        await settle()
        expect(order()).toContain(chat('D').id)
        if (mode === 'removed') {
          send({ type: 'removed', key: WT })
        } else {
          harness.setServers(store, [{ ...CAPABLE, pairingRevision: 2 }])
          snapshot()
        }
        await settle()
        expect(pending()).toEqual(mode === 'removed' ? [] : [ENV])
        if (mode === 'removed') {
          expect(store.getState().unifiedTabsByWorktree[WT] ?? []).toEqual([])
          expect(store.getState().groupsByWorktree[WT] ?? []).toEqual([])
        } else {
          expect(order()).toContain(c.id)
        }
      }
    )

    it('keeps the selected chat in every commit from an empty stream through publication', async () => {
      const { store, snapshot, publish, draw, order, selected } = start()
      snapshot()
      await settle()
      draw()
      const commits: string[][] = []
      const stop = store.subscribe((state, prev) => {
        if (state.groupsByWorktree !== prev.groupsByWorktree) {
          commits.push([selected() ?? '', state.activeTabType, ...order()])
        }
      })
      await publish(setup)
      expect(pending()).toEqual([ENV])
      await publish(setup)
      await publish(setup, c)
      stop()
      expect(commits.length).toBeGreaterThanOrEqual(2)
      for (const [active, type, ...tabs] of commits) {
        expect(active).toBe(c.id)
        expect(type).toBe('agent-session')
        expect(tabs.sort()).toEqual([c.id, setupId].sort())
      }
      expect(pending()).toEqual([])
      await publish(setup)
      expect(order()).toEqual([setupId])
    })

    it('respects switching away with two pending chats and a different root group', async () => {
      const { store, snapshot, publish, draw, order, selected } = start()
      const second = chat('D')
      draw()
      draw(second)
      snapshot(layoutFor(WT, [setup]))
      await settle()
      expect(selected()).toBe(second.id)
      expect(order()).toEqual(expect.arrayContaining([setupId, c.id, second.id]))
      store.getState().activateTab(setupId)
      await publish(setup, second)
      expect(selected()).toBe(setupId)
      expect(pending(second.id)).toEqual([])
      expect(pending()).toEqual([ENV])
    })

    it('keeps Chat when it publishes first and Setup joins later', async () => {
      const { snapshot, publish, draw, selected } = start()
      draw()
      snapshot(serverLayout([c]))
      await settle()
      expect(pending()).toEqual([])
      await publish(c, setup)
      expect(selected()).toBe(c.id)
    })

    it('admits a late route with a replied chat and a desktop simulator but drops a stale mirror row', async () => {
      const { store, snapshot, draw, order } = start(false)
      draw()
      recordUnlistedCreatedChat(WT, c.entityId, host)
      store
        .getState()
        .createUnifiedTab(WT, 'simulator', { id: 'sim', label: 'Simulator', executionHostId: host })
      mocks.owners.delete(WT)
      harness.install(store)
      snapshot(serverLayout([setup]))
      await settle()
      mocks.owners.set(WT, ENV)
      store.setState({ repos: [] })
      await settle()
      expect(order().sort()).toEqual([setupId, c.id, 'sim'].sort())
      expect(pending()).toEqual([ENV])
      forgetDesktopCreatedServerTabsOf(WT, host)
      expect(pending('sim')).toEqual([])
    })

    it('retires a refusal without synthesizing a Retry tab', async () => {
      const { snapshot, order } = start()
      pendingChatLaunch(c.entityId).callers.outcome = 'failed'
      notifyStructuredLaunchListeners(c.entityId)
      snapshot(serverLayout([setup]))
      await settle()
      expect(order()).toEqual([setupId])
      expect(pending()).toEqual([])
    })

    it('keeps a failed Retry surface, re-arms the retry and waits through unknown and successful replies', async () => {
      const { snapshot, publish, draw, selected } = start()
      const state = pendingChatLaunch(c.entityId)
      draw()
      state.callers.outcome = 'failed'
      notifyStructuredLaunchListeners(c.entityId)
      expect(pending()).toEqual([])
      snapshot(serverLayout([setup]))
      await settle()
      expect(selected()).toBe(c.id)
      state.callers = createStructuredLaunchCallerGroup({ kind: 'retry' })
      notifyStructuredLaunchListeners(c.entityId)
      expect(pending()).toEqual([ENV])
      for (const outcome of ['unknown', 'published'] as const) {
        state.callers.outcome = outcome
        notifyStructuredLaunchListeners(c.entityId)
        await publish({ ...setup, customTitle: outcome })
        expect(pending()).toEqual([ENV])
        expect(selected()).toBe(c.id)
      }
      await publish(setup, c)
      expect(pending()).toEqual([])
    })

    it('suppresses late affirmative publication after closing a provisional chat', async () => {
      const { store, snapshot, draw, order } = start()
      pendingChatLaunch(c.entityId)
      draw()
      store.getState().closeUnifiedTab(c.id)
      expect(pending()).toEqual([])
      expect(order()).not.toContain(c.id)
      snapshot(serverLayout([setup, { ...c, id: 'late-alias' }]))
      await settle()
      expect(order()).toEqual([setupId])
    })

    it('keeps a restored uncertain launch through reconnect and prunes only missing owned rows', async () => {
      const { store, snapshot, draw, order } = start(false)
      const state = pendingChatLaunch(c.entityId)
      state.visibilityUnknown = true
      notifyStructuredLaunchListeners(c.entityId)
      clearStructuredLaunchStateStoreForTests()
      draw()
      noteDesktopCreatedServerTab(ENV, WT, 'missing')
      noteDesktopCreatedServerTab('other', WT, c.id)
      harness.install(store)
      snapshot(serverLayout([setup]))
      await settle()
      expect(order()).toContain(c.id)
      expect(pending('missing')).toEqual([])
      harness.setServers(store, [{ ...CAPABLE, pairingRevision: 2 }])
      snapshot(serverLayout([setup]))
      await settle()
      expect(order()).toContain(c.id)
      snapshot(serverLayout([setup, c]))
      await settle()
      expect(pending()).toEqual(['other'])
    })

    it('does not consume a different window’s receipt', async () => {
      const { snapshot, draw, store } = start()
      draw()
      setWindowOwnershipSnapshot({
        claims: [],
        ownerByWorkspace: { [workspaceIdentityOf(host, WT)]: 'elsewhere' }
      })
      try {
        snapshot(serverLayout([setup, c]))
        await settle()
        expect(desktopCreatedServerTabHolds(ENV, store.getState).isTabHeld(WT, c.id)).toBe(false)
        expect(pending()).toEqual([ENV])
      } finally {
        setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
      }
    })
    const browsers = () => mirrorBrowserRequests(start(), setup)
    it.each(['mirror first', 'reply first'])(
      'keeps one browser through adoption and publication (%s)',
      async (ordering) => {
        const { snapshot, open, requests, mirror, layout, closed, order, send, sender } = browsers()
        const result = open()
        const { id, reply } = requests[0]!
        snapshot(serverLayout([setup]))
        await settle()
        expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
        expect(order()).toContain(id)
        if (ordering === 'mirror first') {
          mirror(id)
        }
        reply({ ok: true, result: { browserPageId: id, frameSeq: 2 } })
        await settle()
        expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
        if (ordering === 'reply first') {
          mirror(id)
        }
        send(sender.records(WT, layout(id), 2))
        expect(await result).toBe(true)
        await settle()
        expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(true)
        expect(order().sort()).toEqual([setupId, id].sort())
        expect(pending(id)).toEqual([])
        expect(closed).toEqual([])
      }
    )

    it.each(['stall', 'end'])(
      'keeps a confirmed page over a stale layout with overlapping creates (%s)',
      async (mode) => {
        const { open, requests, mirror, snapshot, order, layout, sender, send } = browsers()
        const one = open()
        const two = open()
        const { id, reply } = requests[0]!
        snapshot(serverLayout([setup]))
        mirror(id)
        vi.useFakeTimers()
        const resync = vi.fn()
        beginLayoutFramePositions(ENV, resync)
        reply({ ok: true, result: { browserPageId: id, frameSeq: 99 } })
        await vi.advanceTimersByTimeAsync(0)
        if (mode === 'end') {
          endLayoutFramePositions(ENV)
        } else {
          await vi.advanceTimersByTimeAsync(5000)
        }
        expect(resync).not.toHaveBeenCalled()
        vi.useRealTimers()
        expect(await one).toBe(true)
        expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
        requests[1]!.reply({ ok: false, error: { code: 'invalid_argument', message: 'refused' } })
        expect(await two).toBe(false)
        await settle()
        expect(order().sort()).toEqual([setupId, id].sort())
        expect(pending(id)).toEqual([ENV])
        send(sender.records(WT, layout(id), 2))
        await settle()
        expect(pending(id)).toEqual([])
      }
    )

    it.each(['delivered', 'omitted', 'stalled'])(
      'keeps a closed page out of every commit with cleanup sequence %s',
      async (mode) => {
        const run = browsers()
        const result = run.open()
        const { id, reply } = run.requests[0]!
        run.snapshot(run.layout(id))
        run.store.getState().closeBrowserTab(id, { reason: 'cleanup' })
        const orders: string[][] = []
        run.store.subscribe(() => orders.push(run.order()))
        run.mirror(id)
        reply({ ok: true, result: { browserPageId: id, frameSeq: 1 } })
        await settle()
        expect(run.closed).toEqual([id])
        vi.useFakeTimers()
        const resync = vi.fn()
        beginLayoutFramePositions(ENV, resync)
        run.cleanup.resolve({
          ok: true,
          result: { closed: true, frameSeq: mode === 'omitted' ? undefined : 2 }
        })
        await vi.advanceTimersByTimeAsync(0)
        if (mode === 'delivered') {
          expect(isFrameDrawnServerWorkspace(ENV, WT)).toBe(false)
          run.send(run.sender.records(WT, serverLayout([setup]), 2))
        }
        await vi.advanceTimersByTimeAsync(5000)
        expect(await result).toBe(false)
        expect(resync).not.toHaveBeenCalled()
        vi.useRealTimers()
        await settle()
        expect(run.order()).toEqual([setupId])
        await run.publish(setup)
        expect(orders.every((order) => !order.includes(id))).toBe(true)
        run.snapshot(run.layout(id))
        await settle()
        expect(run.order()).toContain(id)
      }
    )
  })
})
