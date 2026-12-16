import { structuredAgentSessionTabId } from '../../../../../../shared/agent-session/view/chat-pane-address'
import { useAppStore } from '@/store/index'
import { holdFrameDrawnProvisionalChatTab } from '@/store/workspace-layout/frames/frame-drawn-chat-tab-placement'
import { mainLayoutFrameSender } from '../../testing/main-loaded-layout-frames.test-fixture'
import * as inventory from '../../../web-session-tabs-sync/inventory/web-runtime-session-snapshot'
import { createWebRuntimeSessionBrowserTabOnHost } from '../../../browser/creation/web-runtime-browser-creation'
import {
  BROWSER_SCREENCAST_RUNTIME_CAPABILITY,
  BROWSER_TAB_CREATE_KNOWN_ID_RUNTIME_CAPABILITY
} from '../../../../../../shared/browser/runtime/browser-runtime-capabilities'
import { vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { createStructuredLaunchCallerGroup } from '@/lib/agent-session/launch/structured-agent-session-launch-callers'
import {
  setStructuredLaunchState,
  type StructuredLaunchState
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { restoreStructuredAgentSessionLaunchIntent } from '@/lib/agent-session/launch/structured-agent-session-launch-intent'
import type {
  PublishedTab,
  PublishedWorkspaceLayout
} from '../../../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import {
  WT,
  ENV,
  NOW,
  type createServerHarness,
  type createFakeLayoutStreams,
  CAPABLE,
  senderSnapshot,
  settle,
  serverLayout,
  runtimeStatusEntry,
  mirrorSnapshot,
  sessionTabs
} from './server-layout-frames.test-fixture'

export function pendingChatLaunch(sessionId: string) {
  const intent = restoreStructuredAgentSessionLaunchIntent({
    worktreeId: WT,
    sessionId,
    executionHostId: toRuntimeExecutionHostId(ENV),
    agent: 'claude',
    expectedRuntimeFence: null,
    clientOperationId: 'op',
    payloadFingerprint: 'fingerprint'
  })
  intent.surfaceAddress = { worktreeId: WT, precedingTabIds: [] }
  const state: StructuredLaunchState = {
    intent,
    identity: 'launch',
    promptDelivery: 'draft',
    promise: Promise.resolve({ sessionId, fence: 0 }),
    visibilityUnknown: false,
    cancelled: false,
    onVisibilityChanged: undefined,
    callers: createStructuredLaunchCallerGroup({
      kind: 'first',
      requestId: 'open',
      stagedPrompt: null
    }),
    selection: {}
  }
  setStructuredLaunchState(state)
  return state
}

export function mirrorBrowserRequests(
  run: ReturnType<typeof startProvisionalFrames>,
  setup: PublishedTab
) {
  const { store } = run
  const status = runtimeStatusEntry('runtime-1', true).status!
  store.setState({
    runtimeStatusByEnvironmentId: new Map([
      [
        ENV,
        {
          status: {
            ...status,
            capabilities: [
              ...status.capabilities!,
              BROWSER_SCREENCAST_RUNTIME_CAPABILITY,
              BROWSER_TAB_CREATE_KNOWN_ID_RUNTIME_CAPABILITY
            ]
          },
          checkedAt: 1
        }
      ]
    ])
  })
  const requests: { id: string; reply: (result: unknown) => void }[] = []
  const cleanup = Promise.withResolvers<unknown>()
  const closed: string[] = []
  const call = ({ method, params }: { method: string; params: { page: string } }) => {
    if (method === 'browser.tabCreate') {
      return new Promise((resolve) => requests.push({ id: params.page, reply: resolve }))
    }
    if (method === 'browser.tabClose') {
      closed.push(params.page)
      return cleanup.promise
    }
    throw new Error(method)
  }
  vi.stubGlobal('window', { api: { runtimeEnvironments: { call } } })
  vi.spyOn(inventory, 'refreshWebRuntimeSessionTabsSnapshot').mockResolvedValue()
  const open = () =>
    createWebRuntimeSessionBrowserTabOnHost(
      {
        worktreeId: WT,
        selectWorktree: false,
        focusOnCreate: false,
        profileId: null,
        placementPreference: 'server'
      },
      ENV
    )
  let version = 1
  const mirror = (...ids: string[]) =>
    mirrorSnapshot(store, ENV, {
      ...sessionTabs([], ++version),
      tabs: ids.map((id) => ({
        id,
        type: 'browser',
        browserPageId: id,
        browserWorkspaceId: id,
        title: 'Page',
        url: 'about:blank',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        isActive: false
      }))
    })
  const layout = (id: string) => ({
    ...serverLayout([
      setup,
      {
        id,
        entityId: id,
        kind: 'browser',
        executionHostId: 'local',
        color: null,
        customTitle: null,
        createdAt: NOW
      }
    ]),
    browserTabs: [{ id, pageIds: [id], sessionProfileId: null }]
  })
  return { ...run, requests, cleanup, closed, open, mirror, layout }
}

export function startProvisionalFrames(
  harness: ReturnType<typeof createServerHarness>,
  streams: ReturnType<typeof createFakeLayoutStreams>,
  c: PublishedTab,
  install = true
) {
  const host = toRuntimeExecutionHostId(ENV)
  const store = harness.mirroredStore()
  vi.spyOn(useAppStore, 'getState').mockImplementation(store.getState)
  store.setState({ activeWorktreeId: WT, activeWorkspaceExecutionHostId: host })
  harness.setServers(store, [CAPABLE])
  if (install) {
    harness.install(store)
  }
  const sender = mainLayoutFrameSender()
  const send = (frame: ReturnType<typeof sender.records>) =>
    streams.send(streams.openTo(ENV), frame)
  const snapshot = (layout?: PublishedWorkspaceLayout) =>
    send(senderSnapshot(sender, layout ? { [WT]: layout } : {}, 1))
  const publish = async (...tabs: PublishedTab[]) => {
    send(sender.records(WT, serverLayout(tabs)))
    await settle()
  }
  const draw = (tab = c) => {
    store.getState().createUnifiedTab(WT, 'agent-session', {
      id: tab.id,
      entityId: tab.entityId,
      executionHostId: host,
      agentSessionAgent: 'claude',
      label: 'Chat'
    })
    holdFrameDrawnProvisionalChatTab({ kind: 'environment', environmentId: ENV }, WT, tab.id)
    store.getState().setActiveTabType('agent-session', WT)
  }
  const order = () => store.getState().groupsByWorktree[WT]?.flatMap((g) => g.tabOrder) ?? []
  const selected = () =>
    store
      .getState()
      .groupsByWorktree[WT]?.find((g) => g.id === store.getState().activeGroupIdByWorktree[WT])
      ?.activeTabId
  return { store, snapshot, publish, draw, order, selected, send, sender }
}

export const chat = (sessionId = 'C'): PublishedTab => ({
  id: structuredAgentSessionTabId(sessionId),
  entityId: sessionId,
  kind: 'agent-session',
  agentSessionAgent: 'claude',
  executionHostId: 'local',
  createdAt: NOW,
  customTitle: null,
  color: null
})
