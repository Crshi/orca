import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from '@/store/shallow'
import type { WorktreePaletteRequestGuard } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import {
  buildPaletteFilterFromSidebarScope,
  type PaletteFilterState
} from '@/components/cmd-j/palette-filter'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { parseCmdJTaskSourceUrl } from '@/lib/workspace/search/worktrees/worktree-palette-task-url-match'
import { getWorktreePaletteCreateActionState } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import type { CmdJActiveGroupSnapshot } from '@/components/cmd-j/quick-action-context'
import type { WorkspaceVisibleTabType } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { PaletteItem } from '../worktree-jump-palette-model'
import type { WorktreeJumpPaletteHostBridge } from '../worktree-jump-palette-host-bridge'

export function useWorktreeJumpPaletteLocalState({
  createLookupGuard,
  visible,
  host
}: {
  createLookupGuard: WorktreePaletteRequestGuard
  visible: boolean
  host?: WorktreeJumpPaletteHostBridge
}) {
  const sidebarScope = useAppStoreFields(
    ['filterRepoIds', 'visibleWorkspaceHostIds', 'workspaceHostScope'],
    useShallow((state) => ({
      filterRepoIds: state.filterRepoIds,
      visibleWorkspaceHostIds: state.visibleWorkspaceHostIds,
      workspaceHostScope: state.workspaceHostScope
    }))
  )
  // Why: an opener may seed the search, e.g. a plugin's Try it shows its commands.
  const seededQuery = useAppStoreFields(['activeModal', 'modalData'], (state) => {
    const seed = state.activeModal === 'worktree-palette' ? state.modalData.query : undefined
    return typeof seed === 'string' ? seed : ''
  })
  const [standaloneQuery, setStandaloneQuery] = useState(seededQuery)
  // 'bots' while the @ scope is on; the @ itself is never part of the query.
  const [standaloneScope, setStandaloneScope] = useState<'all' | 'bots'>('all')
  const query = host ? host.query : standaloneQuery
  const setQuery = host ? host.setQuery : setStandaloneQuery
  const scope = host ? host.scope : standaloneScope
  const setScope = host ? host.setScope : setStandaloneScope
  const liveScopeRef = useRef(scope)
  useLayoutEffect(() => {
    liveScopeRef.current = scope
  }, [scope])
  // What the other sections last searched, held while scoped so their work stays memoized.
  const [scopeHeldQuery, setScopeHeldQuery] = useState('')
  const scoped = scope === 'bots'
  const deferredQuery = useDeferredValue(query)
  const liveQueryRef = useRef(query)
  // Keyboard handlers must see the current query before effects flush.
  // react-doctor-disable-next-line react-doctor/no-ref-current-in-render
  liveQueryRef.current = query
  // Showing only bots, a link is searched as a bot name; the recovery row hands it back.
  const taskSourceUrl = useMemo(
    () => (scoped ? null : parseCmdJTaskSourceUrl(query)),
    [query, scoped]
  )
  const paletteSearchQuery = taskSourceUrl ? query.trim() : deferredQuery.trim()
  const deferredCreateAction = useMemo(
    () => getWorktreePaletteCreateActionState({ query: deferredQuery }),
    [deferredQuery]
  )
  const createWorktreeName = taskSourceUrl ? query.trim() : deferredCreateAction.createWorktreeName
  const showCreateAction =
    !scoped && (deferredCreateAction.showCreateAction || taskSourceUrl !== null)
  const [selectedItemId, setSelectedItemId] = useState('')
  const latestQueryRef = useRef('')
  const autoSelectedItemIdRef = useRef<string | null>(null)
  // Create is armed by an explicit keyboard/pointer move, except for task URLs.
  const selectionMovedByUserRef = useRef(false)
  const digitShortcutItemsRef = useRef<readonly PaletteItem[]>([])
  const [filter, setFilter] = useState<PaletteFilterState>(() =>
    buildPaletteFilterFromSidebarScope(sidebarScope)
  )
  const [standaloneDialogElement, setStandaloneDialogElement] = useState<HTMLElement | null>(null)
  const dialogElement = host ? host.dialogElement : standaloneDialogElement
  const setDialogElement = host ? host.setDialogElement : setStandaloneDialogElement
  const previousWorktreeIdRef = useRef<string | null>(null)
  const previousActiveTabTypeRef = useRef<WorkspaceVisibleTabType>('terminal')
  const previousBrowserPageIdRef = useRef<string | null>(null)
  const previousBrowserFocusTargetRef = useRef<'webview' | 'address-bar' | null>(null)
  const previousFocusElementRef = useRef<HTMLElement | null>(null)
  const activeGroupSnapshotRef = useRef<CmdJActiveGroupSnapshot | null>(null)
  const wasVisibleRef = useRef(false)
  const skipRestoreFocusRef = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const standaloneInputRef = useRef<HTMLInputElement>(null)
  const inputRef = host ? host.inputRef : standaloneInputRef
  const fallbackFocusOuterFrameRef = useRef<number | null>(null)
  const fallbackFocusInnerFrameRef = useRef<number | null>(null)
  const preserveCreateLookupOnCloseRef = useRef(false)
  const [expandedSectionCaps, setExpandedSectionCaps] = useState<Record<string, number>>({})

  // Reset expansion and seed each open before the palette paints.
  const [previousQuery, setPreviousQuery] = useState(query)
  const [previousVisible, setPreviousVisible] = useState(visible)
  const visibilityChanged = previousVisible !== visible
  if (previousQuery !== query || visibilityChanged) {
    setPreviousQuery(query)
    setPreviousVisible(visible)
    setExpandedSectionCaps({})
    if (visibilityChanged && visible) {
      // A reopen during the close linger starts from the top, like a fresh open.
      if (!host) {
        setStandaloneQuery(seededQuery)
        setStandaloneScope('all')
      }
      setSelectedItemId('')
      setFilter(buildPaletteFilterFromSidebarScope(sidebarScope))
      setScopeHeldQuery('')
    }
  }
  return {
    query,
    setQuery,
    scope,
    setScope,
    scopeHeldQuery,
    setScopeHeldQuery,
    deferredQuery,
    liveQueryRef,
    taskSourceUrl,
    paletteSearchQuery,
    createWorktreeName,
    showCreateAction,
    selectedItemId,
    setSelectedItemId,
    latestQueryRef,
    autoSelectedItemIdRef,
    selectionMovedByUserRef,
    digitShortcutItemsRef,
    filter,
    setFilter,
    dialogElement,
    setDialogElement,
    previousWorktreeIdRef,
    previousActiveTabTypeRef,
    previousBrowserPageIdRef,
    previousBrowserFocusTargetRef,
    previousFocusElementRef,
    activeGroupSnapshotRef,
    wasVisibleRef,
    skipRestoreFocusRef,
    listRef,
    inputRef,
    liveScopeRef,
    fallbackFocusOuterFrameRef,
    fallbackFocusInnerFrameRef,
    createLookupGuard,
    preserveCreateLookupOnCloseRef,
    expandedSectionCaps,
    setExpandedSectionCaps
  }
}

export type WorktreeJumpPaletteLocalState = ReturnType<typeof useWorktreeJumpPaletteLocalState>
