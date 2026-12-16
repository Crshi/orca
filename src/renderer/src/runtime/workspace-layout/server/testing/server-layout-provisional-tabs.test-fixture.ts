import { getDefaultWorkspaceSession } from '../../../../../../shared/orca-profiles/constants'
import { makeUnifiedTab, makeTabGroup } from '@/store/slices/tabs/tab-group.test-fixture'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { createStructuredLaunchCallerGroup } from '@/lib/agent-session/launch/structured-agent-session-launch-callers'
import {
  setStructuredLaunchState,
  type StructuredLaunchState
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { restoreStructuredAgentSessionLaunchIntent } from '@/lib/agent-session/launch/structured-agent-session-launch-intent'
import { WT, ENV } from './server-layout-frames.test-fixture'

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
  const attempt = { kind: 'first', requestId: 'open', stagedPrompt: null } as const
  const state: StructuredLaunchState = {
    intent,
    identity: 'launch',
    promptDelivery: 'draft',
    promise: Promise.resolve({ sessionId, fence: 0 }),
    visibilityUnknown: false,
    cancelled: false,
    onVisibilityChanged: undefined,
    callers: createStructuredLaunchCallerGroup(attempt),
    selection: {}
  }
  setStructuredLaunchState(state)
  return state
}

export function savedSimulatorSession() {
  const host = toRuntimeExecutionHostId(ENV)
  return {
    ...getDefaultWorkspaceSession(),
    unifiedTabs: {
      [WT]: [
        makeUnifiedTab({
          id: 'sim',
          worktreeId: WT,
          groupId: 'saved',
          contentType: 'simulator',
          executionHostId: host
        })
      ]
    },
    tabGroups: {
      [WT]: [makeTabGroup({ id: 'saved', worktreeId: WT, tabOrder: ['sim'], activeTabId: 'sim' })]
    }
  }
}
