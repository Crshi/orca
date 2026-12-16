import { closedMirrorPage } from '@/runtime/workspace-layout/server/server-layout-apply-routes'
import { structuredAgentSessionTabId } from '../../../../../shared/agent-session/view/chat-pane-address'
import { createSimulatorTabStorage } from './simulator-tab-storage'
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

const simulators = createSimulatorTabStorage()
const provisional = new Map<string, Set<string>>()
const rowsById = new WeakMap<readonly Tab[], Map<string, Tab>>()

export function drawnServerTab(state: AppState, workspace: string, id: string) {
  const rows = state.unifiedTabsByWorktree[workspace]
  if (!rows) {
    return
  }
  let index = rowsById.get(rows)
  if (!index) {
    index = new Map(rows.map((tab) => [tab.id, tab]))
    rowsById.set(rows, index)
  }
  return index.get(id)
}

function owned(tab: Tab, host: ExecutionHostId): boolean {
  return tab.executionHostId === host && isTabOwnedByThisWindow(tab.worktreeId, tab.id, host)
}

export function noteDesktopCreatedServerTab(
  environmentId: string,
  workspace: string,
  id: string,
  simulator = false
): void {
  const key = `${environmentId}\0${workspace}`
  if (simulator) {
    return simulators.set(key, id, true)
  }
  const ids = provisional.get(key) ?? new Set<string>()
  ids.add(id)
  provisional.set(key, ids)
}

export function forgetDesktopCreatedServerTabsOf(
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
  for (const tabId of id ? [id] : [...(ids ?? []), ...(simulators.get(key) ?? [])]) {
    if (!isTabOwnedByThisWindow(workspace, tabId, host)) {
      continue
    }
    ids?.delete(tabId)
    simulators.set(key, tabId, false)
  }
  if (!ids?.size) {
    provisional.delete(key)
  }
}

export function hasDesktopCreatedServerTab(environmentId: string, workspace: string, id: string) {
  const key = `${environmentId}\0${workspace}`
  return !!provisional.get(key)?.has(id) || !!simulators.get(key)?.has(id)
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

export function reconcileDesktopCreatedServerTabs(
  state: AppState,
  environmentId: string,
  workspace: string,
  listed: Set<string>,
  admitting: boolean
): void {
  const key = `${environmentId}\0${workspace}`
  const host = toRuntimeExecutionHostId(environmentId)
  const ids = provisional.get(key)
  for (const id of ids ?? []) {
    const row = drawnServerTab(state, workspace, id)
    if (
      row && owned(row, host)
        ? listed.has(id) || listed.has(row.entityId) || launchLifecycle(row) === 'failed'
        : admitting && isTabOwnedByThisWindow(workspace, id, host)
    ) {
      ids?.delete(id)
    }
  }
  if (!ids?.size) {
    provisional.delete(key)
  }
  for (const id of simulators.get(key) ?? []) {
    const row = drawnServerTab(state, workspace, id)
    if (
      isTabOwnedByThisWindow(workspace, id, host) &&
      (listed.has(id) ||
        (row && listed.has(row.entityId)) ||
        (admitting && row?.contentType !== 'simulator'))
    ) {
      simulators.set(key, id, false)
    }
  }
  if (!admitting) {
    return
  }
  for (const tab of state.unifiedTabsByWorktree[workspace] ?? []) {
    if (listed.has(tab.id) || listed.has(tab.entityId) || !owned(tab, host)) {
      continue
    }
    const lifecycle = launchLifecycle(tab)
    if (
      tab.contentType === 'simulator' ||
      (tab.contentType === 'agent-session' &&
        lifecycle !== 'failed' &&
        (lifecycle || isUnlistedCreatedChat(workspace, tab.entityId, host)))
    ) {
      noteDesktopCreatedServerTab(environmentId, workspace, tab.id, tab.contentType === 'simulator')
    }
  }
}

export function desktopCreatedServerTabHolds(
  environmentId: string,
  getState: () => AppState,
  draws: (workspace: string) => boolean = () => true
): HeldDrawnTabs {
  const host = toRuntimeExecutionHostId(environmentId)
  const created = (workspace: string, id: string): boolean => {
    if (!draws(workspace)) {
      return false
    }
    const key = `${environmentId}\0${workspace}`
    const row = drawnServerTab(getState(), workspace, id)
    if (
      row &&
      (provisional.get(key)?.has(id) ||
        (row.contentType === 'simulator' && simulators.get(key)?.has(id)))
    ) {
      return owned(row, host)
    }
    if (row && launchLifecycle(row) === 'failed') {
      return owned(row, host)
    }
    const record = readStructuredAgentLaunchRecord(id)
    if (record?.lifecycle !== 'failed') {
      return false
    }
    const retry = drawnServerTab(
      getState(),
      workspace,
      record.tabId ?? structuredAgentSessionTabId(id)
    )
    return (
      !!retry && retry.entityId === id && owned(retry, host) && launchLifecycle(retry) === 'failed'
    )
  }
  return {
    isTabHeld: (workspace, id) =>
      closedMirrorPage(environmentId, workspace, id) ||
      created(workspace, id) ||
      hasStructuredAgentLaunchCancellationTombstonePersisted(id, host),
    isGroupLayoutHeld: () => false,
    keepsInMainGroups: created
  }
}
