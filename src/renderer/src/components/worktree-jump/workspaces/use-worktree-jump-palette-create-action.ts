import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { CREATE_WORKTREE_ITEM_ID } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import {
  clearPendingCmdJCommands,
  drainPendingCmdJCommands,
  hasPendingCmdJCommands,
  markHeadCmdJActivateWaitingForDomain,
  peekPendingCmdJCommands,
  shiftPendingCmdJCommand,
  subscribeCmdJCommandQueue,
  subscribeCmdJRowIndexJump,
  type CmdJNavAction,
  type CmdJQueuedCommand
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { activateWorktreeJumpPaletteHintEntry } from '../rows/worktree-jump-palette-entry'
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
  const { selectionMovedByUserRef, listRef } = createWorktreeInput
  const openFilterMenuRef = useRef<
    ((queuedCommands?: readonly CmdJQueuedCommand[]) => boolean) | null
  >(null)
  const [filterMenuOpen, setFilterMenuOpen] = useState(false)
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
    if (!visible || filterMenuOpen) {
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
        const remaining = peekPendingCmdJCommands().slice()
        const opened = openFilterMenuRef.current?.(remaining) === true
        if (opened) {
          drainPendingCmdJCommands()
          break
        }
        // Opener unavailable (e.g. bot scope or single-axis model): leave remaining commands to drain normally.
        continue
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
        markHeadCmdJActivateWaitingForDomain()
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
      if (matchedEntry?.type === 'hint') {
        if (matchedEntry.onSeeMore) {
          activateWorktreeJumpPaletteHintEntry({
            entry: matchedEntry,
            renderKey: listEntryRenderKeys[matchIndex] ?? matchedEntry.id,
            selectionItemIds,
            listEl: listRef.current,
            setSelectedItemId,
            inputEl: inputRef.current
          })
          // Wait for the expanded rows to commit before draining any subsequent queued commands.
          break
        }
        continue
      }
      if (
        matchedEntry &&
        matchedEntry.type !== 'section-header' &&
        matchedEntry.type !== 'create-worktree' &&
        !(matchedEntry.type === 'quick-action' && matchedEntry.result.disabled)
      ) {
        clearPendingCmdJCommands()
        if (matchedEntry.type === 'task') {
          handleSelectTask(matchedEntry.result, next.modKey)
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
    filterMenuOpen,
    handleCreateWorktree,
    handleSelectItem,
    handleSelectTask,
    hasQuery,
    inputRef,
    listEntries,
    listEntryRenderKeys,
    listRef,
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
  const registerOpenFilterMenu = useCallback(
    (opener: ((queuedCommands?: readonly CmdJQueuedCommand[]) => boolean) | null) => {
      openFilterMenuRef.current = opener
    },
    []
  )
  return {
    handleCreateWorktree,
    handleCloseAutoFocus,
    focusPaletteInput,
    setDialogElementFromNode,
    registerOpenFilterMenu,
    filterMenuOpen,
    setFilterMenuOpen
  }
}

export type WorktreeJumpPaletteCreateAction = ReturnType<typeof useWorktreeJumpPaletteCreateAction>
