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
import type { PublishedTab } from '../../../../../../shared/workspace-layout/published-layout/workspace-layout-published'
import {
  WT,
  ENV,
  NOW,
  type TestStore,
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

export function mirrorBrowserRequests(store: TestStore, setup: PublishedTab) {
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
  return { requests, cleanup, closed, open, mirror, layout }
}
