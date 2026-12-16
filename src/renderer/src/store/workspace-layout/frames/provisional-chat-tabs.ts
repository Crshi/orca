import { structuredAgentSessionTabId } from '../../../../../shared/agent-session/view/chat-pane-address'
import { isTabOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import {
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  readStructuredAgentLaunchRecord,
  hasStructuredAgentLaunchCancellationTombstonePersisted
} from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import { isUnlistedCreatedChat } from '@/lib/agent-session/launch/pane/structured-agent-session-unlisted-created-chats'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AppState } from '@/store/types'
import type { HeldDrawnTabs } from '@/store/workspace-layout/frames/workspace-layout-frame-held-tabs'

const provisional = new Map<string, Set<string>>()
const emptyRows: readonly Tab[] = []
const indexes = new WeakMap<readonly Tab[], { byId: Map<string, Tab>; chats: Map<string, Tab> }>()

export function drawnServerTabIndex(state: AppState, workspace: string) {
  const rows = state.unifiedTabsByWorktree[workspace] ?? emptyRows
  let index = indexes.get(rows)
  if (!index) {
    index = { byId: new Map(), chats: new Map() }
    for (const tab of rows) {
      index.byId.set(tab.id, tab)
      if (tab.contentType === 'agent-session') {
        index.chats.set(tab.entityId, tab)
      }
    }
    indexes.set(rows, index)
  }
  return index
}

function owned(tab: Tab, host: ExecutionHostId): boolean {
  return tab.executionHostId === host && isTabOwnedByThisWindow(tab.worktreeId, tab.id, host)
}

export function noteProvisionalChatTab(environmentId: string, workspace: string, id: string): void {
  const key = `${environmentId}\0${workspace}`
  provisional.set(key, (provisional.get(key) ?? new Set<string>()).add(id))
}

export function forgetProvisionalChatTabs(
  workspace: string,
  host?: ExecutionHostId,
  id?: string
): void {
  const owner = parseExecutionHostId(host)
  if (owner?.kind !== 'runtime') {
    return
  }
  const key = `${owner.environmentId}\0${workspace}`
  const ids = provisional.get(key)
  if (id === undefined || (ids?.delete(id) && !ids.size)) {
    provisional.delete(key)
  }
}

export function hasProvisionalChatTab(environmentId: string, workspace: string, id: string) {
  return !!provisional.get(`${environmentId}\0${workspace}`)?.has(id)
}

function launchLifecycle(tab: Tab) {
  const record =
    tab.contentType === 'agent-session' && readStructuredAgentLaunchRecord(tab.entityId)
  return record &&
    record.executionHostId === tab.executionHostId &&
    (!record.surfaceAddress || record.surfaceAddress.worktreeId === tab.worktreeId) &&
    (record.tabId ?? structuredAgentSessionTabId(tab.entityId)) === tab.id
    ? record.lifecycle
    : undefined
}

export function reconcileProvisionalChatTabs(
  state: AppState,
  environmentId: string,
  workspace: string,
  publishedIds: Iterable<string>,
  admitting: boolean
): void {
  const key = `${environmentId}\0${workspace}`
  const host = toRuntimeExecutionHostId(environmentId)
  const ids = provisional.get(key)
  if (!admitting && !ids) {
    return
  }
  const listed = new Set(publishedIds)
  const index = drawnServerTabIndex(state, workspace)
  for (const id of ids ?? []) {
    const row = index.byId.get(id)
    if (
      row && owned(row, host)
        ? listed.has(id) || listed.has(row.entityId) || launchLifecycle(row) === 'failed'
        : admitting && (!row || isTabOwnedByThisWindow(workspace, id, host))
    ) {
      ids?.delete(id)
    }
  }
  if (!ids?.size) {
    provisional.delete(key)
  }
  if (!admitting) {
    return
  }
  for (const tab of state.unifiedTabsByWorktree[workspace] ?? []) {
    if (tab.contentType !== 'agent-session' || listed.has(tab.id) || listed.has(tab.entityId)) {
      continue
    }
    const lifecycle = launchLifecycle(tab)
    if (
      lifecycle !== 'failed' &&
      (lifecycle || isUnlistedCreatedChat(workspace, tab.entityId, host)) &&
      owned(tab, host)
    ) {
      noteProvisionalChatTab(environmentId, workspace, tab.id)
    }
  }
}

export function drawnChat(state: AppState, workspace: string, id: string) {
  const index = drawnServerTabIndex(state, workspace)
  const row = index.byId.get(id) ?? index.chats.get(id)
  return row?.contentType === 'agent-session' ? row : undefined
}

export function provisionalChatHolds(
  environmentId: string,
  getState: () => AppState,
  draws: (workspace: string) => boolean = () => true,
  otherTabs?: HeldDrawnTabs
): HeldDrawnTabs {
  const host = toRuntimeExecutionHostId(environmentId)
  const created = (workspace: string, id: string): boolean => {
    const row = drawnChat(getState(), workspace, id)
    if (!row) {
      return otherTabs?.isTabHeld(workspace, id) ?? false
    }
    if (!draws(workspace) || row.executionHostId !== host) {
      return false
    }
    const candidate =
      hasProvisionalChatTab(environmentId, workspace, row.id) || launchLifecycle(row) === 'failed'
    return candidate && owned(row, host)
  }
  return {
    isTabHeld: (workspace, id) =>
      created(workspace, id) || hasStructuredAgentLaunchCancellationTombstonePersisted(id, host),
    isGroupLayoutHeld: () => false,
    keepsInMainGroups: created
  }
}
