import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { CREATE_WORKTREE_ITEM_ID } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import {
  clearPendingCmdJCommands,
  hasPendingCmdJCommands,
  peekPendingCmdJCommands,
  shiftPendingCmdJCommand,
  subscribeCmdJCommandQueue,
  subscribeCmdJRowIndexJump,
  type CmdJNavAction
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import type { WorktreeJumpPaletteFilter } from '../results/use-worktree-jump-palette-filter'
import type { WorktreeJumpPaletteListEntries } from '../results/use-worktree-jump-palette-list-entries'
import type { WorktreeJumpPaletteLocalState } from '../state/use-worktree-jump-palette-local-state'
import type { WorktreeJumpPaletteQuickActions } from './use-worktree-jump-palette-quick-actions'
import type { WorktreeJumpPaletteSections } from '../results/use-worktree-jump-palette-sections'
import type { useWorktreeJumpPaletteSelectionActions } from '../selection/use-worktree-jump-palette-selection-actions'
import type { WorktreeJumpPaletteSelectionLifecycle } from '../selection/use-worktree-jump-palette-selection-lifecycle'
import type { WorktreeJumpPaletteStoreState } from '../state/use-worktree-jump-palette-store-state'
import type { WorktreeJumpPaletteWorktrees } from './use-worktree-jump-palette-worktrees'
import type { WorktreeJumpPaletteTaskUrl } from '../tasks/use-worktree-jump-palette-task-url'
import { createWorktreeJumpPaletteWorktreeHandler } from './worktree-jump-palette-create-worktree'

const PAGE_STEP_ROWS = 8

function stepSelectionId(
  selectionItemIds: readonly string[],
  currentId: string,
  action: CmdJNavAction
): string {
  const count = selectionItemIds.length
  if (count === 0) {
    return currentId
  }
  const currentIndex = selectionItemIds.indexOf(currentId)
  if (action === 'first') {
    return selectionItemIds[0] ?? currentId
  }
  if (action === 'last') {
    return selectionItemIds[count - 1] ?? currentId
  }
  if (action === 'next') {
    return selectionItemIds[currentIndex === -1 ? 0 : (currentIndex + 1) % count] ?? currentId
  }
  if (action === 'prev') {
    return (
      selectionItemIds[currentIndex === -1 ? count - 1 : (currentIndex - 1 + count) % count] ??
      currentId
    )
  }
  if (action === 'page-down') {
    const base = Math.max(0, currentIndex)
    return selectionItemIds[Math.min(count - 1, base + PAGE_STEP_ROWS)] ?? currentId
  }
  const base = Math.max(0, currentIndex)
  return selectionItemIds[Math.max(0, base - PAGE_STEP_ROWS)] ?? currentId
}

type WorktreeJumpPaletteCreateActionInput = WorktreeJumpPaletteStoreState &
  WorktreeJumpPaletteLocalState &
  WorktreeJumpPaletteFilter &
  WorktreeJumpPaletteQuickActions &
  WorktreeJumpPaletteSections &
  WorktreeJumpPaletteListEntries &
  ReturnType<typeof useWorktreeJumpPaletteSelectionActions> &
  WorktreeJumpPaletteSelectionLifecycle &
  WorktreeJumpPaletteTaskUrl &
  Pick<WorktreeJumpPaletteWorktrees, 'hasQuery'> & { revealResultsNow: () => void }

export function useWorktreeJumpPaletteCreateAction({
  digitShortcutItemsRef,
  paletteSections,
  listEntries,
  listEntryRenderKeys,
  selectionItemIds,
  commandSelectedItemId,
  setSelectedItemId,
  listedDomainReadiness,
  visible,
  hasQuery,
  query,
  scope,
  deferredQuery,
  handleSelectItem,
  handleSelectTask,
  inputRef,
  setDialogElement,
  resultsReady,
  revealResultsNow,
  ...createWorktreeInput
}: WorktreeJumpPaletteCreateActionInput) {
  const { selectionMovedByUserRef } = createWorktreeInput
  const openFilterMenuRef = useRef<(() => boolean) | null>(null)
  const [queueVersion, setQueueVersion] = useState(0)

  useEffect(() => subscribeCmdJCommandQueue(() => setQueueVersion((v) => v + 1)), [])

  useLayoutEffect(() => {
    digitShortcutItemsRef.current = paletteSections.visibleOpenTabItems
  }, [digitShortcutItemsRef, paletteSections])

  // Fast path for live digit jumps when results are committed and no earlier commands are queued.
  useEffect(() => {
    if (!visible || hasQuery || query.length > 0 || scope === 'bots') {
      return
    }
    return subscribeCmdJRowIndexJump((index) => {
      if (!resultsReady || deferredQuery !== query || hasPendingCmdJCommands()) {
        if (!resultsReady) {
          revealResultsNow()
        }
        return false
      }
      const item = digitShortcutItemsRef.current[index]
      if (item) {
        handleSelectItem(item)
      }
      return true
    })
  }, [
    deferredQuery,
    digitShortcutItemsRef,
    handleSelectItem,
    hasQuery,
    query,
    resultsReady,
    revealResultsNow,
    scope,
    visible
  ])

  const handleCreateWorktree = createWorktreeJumpPaletteWorktreeHandler(createWorktreeInput)

  // Drain the single ordered command queue deterministically against committed rows.
  useEffect(() => {
    if (!visible) {
      return
    }
    if (!resultsReady || deferredQuery !== query || !hasPendingCmdJCommands()) {
      return
    }

    let currentId = commandSelectedItemId
    let userMoved = selectionMovedByUserRef.current
    let selectionChanged = false

    while (peekPendingCmdJCommands().length > 0) {
      const next = peekPendingCmdJCommands()[0]!
      if (next.kind === 'nav') {
        shiftPendingCmdJCommand()
        currentId = stepSelectionId(selectionItemIds, currentId, next.action)
        userMoved = true
        selectionChanged = true
        continue
      }
      if (next.kind === 'tab-filter') {
        shiftPendingCmdJCommand()
        if (selectionChanged) {
          selectionMovedByUserRef.current = userMoved
          setSelectedItemId(currentId)
          selectionChanged = false
        }
        openFilterMenuRef.current?.()
        break
      }
      if (next.kind === 'row-index-jump') {
        shiftPendingCmdJCommand()
        if (!hasQuery && query.length === 0 && scope !== 'bots') {
          const item = digitShortcutItemsRef.current[next.index]
          if (item) {
            clearPendingCmdJCommands()
            handleSelectItem(item)
            return
          }
        }
        continue
      }
      // Automatic Enter (no explicit row choice) waits until listed-domain classification settles for this query.
      if (!userMoved && listedDomainReadiness === 'loading') {
        break
      }
      shiftPendingCmdJCommand()
      if (!userMoved && listedDomainReadiness === 'failed') {
        toast.error(
          translate(
            'worktreeJumpPalette.domainLookupFailed',
            'Could not verify domain. Enter an http:// or https:// URL.'
          )
        )
        clearPendingCmdJCommands()
        break
      }
      if (currentId === CREATE_WORKTREE_ITEM_ID) {
        clearPendingCmdJCommands()
        handleCreateWorktree()
        return
      }
      const matchIndex = listEntries.findIndex(
        (entry, index) => (listEntryRenderKeys[index] ?? entry.id) === currentId
      )
      const matchedEntry = matchIndex !== -1 ? listEntries[matchIndex] : undefined
      if (
        matchedEntry &&
        matchedEntry.type !== 'section-header' &&
        matchedEntry.type !== 'hint' &&
        matchedEntry.type !== 'create-worktree'
      ) {
        clearPendingCmdJCommands()
        if (matchedEntry.type === 'task' && next.modKey) {
          handleSelectTask(matchedEntry.result, true)
        } else {
          handleSelectItem(matchedEntry)
        }
        return
      }
    }

    if (selectionChanged) {
      selectionMovedByUserRef.current = userMoved
      setSelectedItemId(currentId)
    }
  }, [
    commandSelectedItemId,
    deferredQuery,
    digitShortcutItemsRef,
    handleCreateWorktree,
    handleSelectItem,
    handleSelectTask,
    hasQuery,
    listEntries,
    listEntryRenderKeys,
    listedDomainReadiness,
    query,
    queueVersion,
    resultsReady,
    scope,
    selectionItemIds,
    selectionMovedByUserRef,
    setSelectedItemId,
    visible
  ])

  const handleCloseAutoFocus = useCallback((event: Event) => event.preventDefault(), [])
  const focusPaletteInput = useCallback(() => inputRef.current?.focus(), [inputRef])
  const setDialogElementFromNode = useCallback(
    (node: HTMLDivElement | null) =>
      setDialogElement(node?.closest<HTMLElement>('[role="dialog"]') ?? null),
    [setDialogElement]
  )
  const registerOpenFilterMenu = useCallback((opener: (() => boolean) | null) => {
    openFilterMenuRef.current = opener
  }, [])
  return {
    handleCreateWorktree,
    handleCloseAutoFocus,
    focusPaletteInput,
    setDialogElementFromNode,
    registerOpenFilterMenu
  }
}

export type WorktreeJumpPaletteCreateAction = ReturnType<typeof useWorktreeJumpPaletteCreateAction>
