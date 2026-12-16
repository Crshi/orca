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
const emptyRows: readonly Tab[] = []
const indexes = new WeakMap<
  readonly Tab[],
  { byId: Map<string, Tab>; chats: Map<string, Tab>; hasSimulator: boolean }
>()

export function drawnServerTabIndex(state: AppState, workspace: string) {
  const rows = state.unifiedTabsByWorktree[workspace] ?? emptyRows
  let index = indexes.get(rows)
  if (!index) {
    index = { byId: new Map(), chats: new Map(), hasSimulator: false }
    for (const tab of rows) {
      index.byId.set(tab.id, tab)
      if (tab.contentType === 'agent-session') {
        index.chats.set(tab.entityId, tab)
      }
      index.hasSimulator ||= tab.contentType === 'simulator'
    }
    indexes.set(rows, index)
  }
  return index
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
  provisional.set(key, (provisional.get(key) ?? new Set<string>()).add(id))
}

export function forgetDesktopCreatedServerTabsOf(
  workspace: string,
  host?: ExecutionHostId,
  id?: string,
  simulator = !id
): void {
  const owner = parseExecutionHostId(host)
  if (owner?.kind !== 'runtime') {
    return
  }
  const key = `${owner.environmentId}\0${workspace}`
  const ids = provisional.get(key)
  const ours = (tabId: string) => isTabOwnedByThisWindow(workspace, tabId, host)
  for (const tabId of id ? [id] : (ids ?? [])) {
    if (ours(tabId)) {
      ids?.delete(tabId)
    }
  }
  if (simulator) {
    const targets = id ? [id] : [...(simulators.get(key) ?? [])]
    simulators.update(
      key,
      targets.filter(ours).map((tabId) => [tabId, false])
    )
  }
  if (!ids?.size) {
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
  const index = drawnServerTabIndex(state, workspace)
  for (const id of ids ?? []) {
    const row = index.byId.get(id)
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
  const updates = new Map<string, boolean>()
  for (const id of simulators.get(key, index.hasSimulator) ?? []) {
    const row = index.byId.get(id)
    const published = listed.has(id) || (row && listed.has(row.entityId))
    const stale = admitting && row?.contentType !== 'simulator'
    if ((published || stale) && isTabOwnedByThisWindow(workspace, id, host)) {
      updates.set(id, false)
    }
  }
  for (const tab of admitting ? (state.unifiedTabsByWorktree[workspace] ?? []) : []) {
    if (listed.has(tab.id) || listed.has(tab.entityId) || !owned(tab, host)) {
      continue
    }
    if (tab.contentType === 'simulator') {
      updates.set(tab.id, true)
    } else if (tab.contentType === 'agent-session') {
      const lifecycle = launchLifecycle(tab)
      const created = lifecycle || isUnlistedCreatedChat(workspace, tab.entityId, host)
      if (created && lifecycle !== 'failed') {
        noteDesktopCreatedServerTab(environmentId, workspace, tab.id)
      }
    }
  }
  if (updates.size) {
    simulators.update(key, updates)
  }
}

export function desktopCreatedServerTabHolds(
  environmentId: string,
  getState: () => AppState,
  draws: (workspace: string) => boolean = () => true
): HeldDrawnTabs {
  const host = toRuntimeExecutionHostId(environmentId)
  const created = (workspace: string, id: string): boolean => {
    const key = `${environmentId}\0${workspace}`
    const index = drawnServerTabIndex(getState(), workspace)
    const row = index.byId.get(id) ?? index.chats.get(id)
    if (!draws(workspace) || !row || row.executionHostId !== host) {
      return false
    }
    const candidate =
      row.contentType === 'simulator'
        ? !!simulators.get(key)?.has(row.id)
        : !!provisional.get(key)?.has(row.id) || launchLifecycle(row) === 'failed'
    return candidate && owned(row, host)
  }
  return {
    isTabHeld: (workspace, id) =>
      created(workspace, id) || hasStructuredAgentLaunchCancellationTombstonePersisted(id, host),
    isGroupLayoutHeld: () => false,
    keepsInMainGroups: created
  }
}
