// Keep desktop-created simulator/chat tabs absent from paired-server frames in this desktop’s localStorage, keyed by server/workspace; published tabs follow server frames. Never serialize or send this record.

import { structuredAgentSessionTabId } from '../../../../../shared/agent-session/view/chat-pane-address'
import { useAppStore } from '@/store/index'
import { isTabOwnedByThisWindow } from '@/lib/workspace/ownership/window-ownership-client'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  readStructuredAgentLaunchRecord,
  hasStructuredAgentLaunchCancellationTombstonePersisted,
  readStructuredAgentLaunchCancellationTombstoneSessionIds
} from '@/lib/agent-session/launch/structured-agent-session-launch-persistence'
import { isUnlistedCreatedChat } from '@/lib/agent-session/launch/pane/structured-agent-session-unlisted-created-chats'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { AppState } from '@/store/types'
import type { HeldDrawnTabs } from '@/store/workspace-layout/frames/workspace-layout-frame-held-tabs'

const STORAGE_KEY = 'orca.desktop-created-server-tabs.v1'

type Entry = { environmentId: string; worktreeId: string; ids: Set<string> }

/** By `environmentId\0worktreeId`; loaded on first use. */
let records: Map<string, Entry> | undefined

function recordMap(refresh = false): Map<string, Entry> {
  // Only layout-owner builds consume these server-frame exceptions.
  if (records && !refresh) {
    return records
  }
  const previous = records
  records = new Map()
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    for (const entry of Array.isArray(saved) ? saved : []) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'string' &&
        typeof entry[1] === 'string' &&
        Array.isArray(entry[2])
      ) {
        const ids = entry[2].filter((id: unknown): id is string => typeof id === 'string')
        records.set(`${entry[0]}\0${entry[1]}`, {
          environmentId: entry[0],
          worktreeId: entry[1],
          ids: new Set(ids)
        })
      }
    }
  } catch {
    records = previous ?? records
  }
  return records
}

function save(map: Map<string, Entry>): void {
  for (const [key, entry] of map) {
    if (entry.ids.size === 0) {
      map.delete(key)
    }
  }
  try {
    const entries = [...map.values()].map((e) => [e.environmentId, e.worktreeId, [...e.ids]])
    if (entries.length === 0) {
      localStorage.removeItem(STORAGE_KEY)
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    }
  } catch {}
}

const entriesOf = (workspace: string): Entry[] =>
  [...recordMap().values()].filter((entry) => entry.worktreeId === workspace)

function owned(tab: Tab, host: ExecutionHostId): boolean {
  return tab.executionHostId === host && isTabOwnedByThisWindow(tab.worktreeId, tab.id, host)
}

export function noteDesktopCreatedServerTab(
  environmentId: string,
  workspace: string,
  id: string
): void {
  const map = recordMap(true)
  const key = `${environmentId}\0${workspace}`
  const entry = map.get(key) ?? { environmentId, worktreeId: workspace, ids: new Set<string>() }
  if (map.get(key) === entry && entry.ids.has(id)) {
    return
  }
  map.set(key, entry)
  entry.ids.add(id)
  save(map)
}

function forgetIn(entries: readonly Entry[], ids: Iterable<string>): void {
  const map = recordMap(true)
  let changed = false
  for (const id of ids) {
    for (const entry of entries) {
      const current = map.get(`${entry.environmentId}\0${entry.worktreeId}`)
      changed = !!current?.ids.delete(id) || changed
    }
  }
  if (changed) {
    save(recordMap())
  }
}

export function forgetDesktopCreatedServerTab(id: string): void {
  for (const entry of recordMap().values()) {
    if (entry.ids.has(id) && liveRow(useAppStore.getState(), entry, id)) {
      forgetIn([entry], [id])
    }
  }
}

function liveRow(state: AppState, entry: Entry, id: string) {
  const rows = state.unifiedTabsByWorktree[entry.worktreeId]
  const host = toRuntimeExecutionHostId(entry.environmentId)
  return rows?.find((tab) => tab.id === id && owned(tab, host))
}

export function forgetDesktopCreatedServerTabsOf(
  workspace: string,
  host?: ExecutionHostId,
  id?: string
): void {
  const entries = entriesOf(workspace).filter(
    (e) => toRuntimeExecutionHostId(e.environmentId) === host
  )
  const ids = entries.flatMap((entry) => (id ? (entry.ids.has(id) ? [id] : []) : [...entry.ids]))
  const ours = ids.filter((key) => isTabOwnedByThisWindow(workspace, key, host))
  if (ours.length) {
    forgetIn(entries, ours)
  }
}

export function desktopCreatedServerTabEnvironments(workspace: string, id: string): string[] {
  return entriesOf(workspace).flatMap((entry) => (entry.ids.has(id) ? [entry.environmentId] : []))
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
  const entry = recordMap().get(`${environmentId}\0${workspace}`)
  const host = toRuntimeExecutionHostId(environmentId)
  const rows = state.unifiedTabsByWorktree[workspace] ?? []
  if (entry) {
    const gone = [...entry.ids].filter((id) => {
      const row = liveRow(state, entry, id)
      return row
        ? listed.has(id) || listed.has(row.entityId) || launchLifecycle(row) === 'failed'
        : admitting && isTabOwnedByThisWindow(workspace, id, host)
    })
    if (gone.length) {
      forgetIn([entry], gone)
    }
  }
  for (const tab of admitting ? rows : []) {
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
      noteDesktopCreatedServerTab(environmentId, workspace, tab.id)
    }
  }
}

export function desktopCreatedServerTabHolds(
  environmentId: string,
  getState: () => AppState
): HeldDrawnTabs {
  const host = toRuntimeExecutionHostId(environmentId)
  const created = (workspace: string, id: string): boolean => {
    const entry = recordMap().get(`${environmentId}\0${workspace}`)
    if (entry?.ids.has(id)) {
      return !!liveRow(getState(), entry, id)
    }
    const rows = getState().unifiedTabsByWorktree[workspace]
    return (
      readStructuredAgentLaunchRecord(id)?.lifecycle === 'failed' &&
      !!rows?.some(
        (tab) => tab.entityId === id && owned(tab, host) && launchLifecycle(tab) === 'failed'
      )
    )
  }
  return {
    isTabHeld: (workspace, id) =>
      created(workspace, id) ||
      (hasStructuredAgentLaunchCancellationTombstonePersisted(id) &&
        readStructuredAgentLaunchCancellationTombstoneSessionIds(host).includes(id)),
    isGroupLayoutHeld: () => false,
    keepsInMainGroups: created
  }
}
