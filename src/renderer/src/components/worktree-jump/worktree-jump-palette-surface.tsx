import { WorktreeJumpPaletteTaskSearchStatus } from './tasks/worktree-jump-palette-task-search-status'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type React from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { CommandDialog, CommandEmpty, CommandInput, CommandList } from '@/components/ui/command'
import { nonLatinCmdkVimLetter } from '@/components/ui/command-vim-keys'
import { TooltipProvider } from '@/components/ui/tooltip'
import PaletteFilterMenu, {
  type PaletteFilterMenuHandle
} from '@/components/cmd-j/PaletteFilterMenu'
import PaletteFilterChips from '@/components/cmd-j/PaletteFilterChips'
import { PaletteLiveStatusProvider } from '@/components/cmd-j/palette-live-status'
import { useTranslate } from '@/i18n/use-translate'
import { isCommandInputCaretKey } from '@/lib/keyboard/command-input-caret-keys'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  clearPendingCmdJCommands,
  enqueueCmdJCommand,
  type CmdJQueuedCommand
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { WorkspaceEmojiSuggestionPopover } from '@/components/workspace-emoji/WorkspaceEmojiSuggestionPopover'
import type { WorktreeJumpPaletteController } from './use-worktree-jump-palette-controller'
import type { WorktreeJumpPaletteHostBridge } from './worktree-jump-palette-host-bridge'
import { WorktreeJumpPaletteEntry } from './rows/worktree-jump-palette-entry'
import { WorktreeJumpPaletteLoadingSkeleton } from './rows/worktree-jump-palette-loading-skeleton'
import { usePaletteKeyboardSelectionReveal } from './selection/use-palette-keyboard-selection-reveal'
import { PaletteState } from './rows/worktree-jump-palette-row-content'
import { WorktreeJumpPaletteFooter } from './WorktreeJumpPaletteFooter'
import {
  getWorktreeJumpPaletteEmptyState,
  getWorktreeJumpPaletteResultCount
} from './results/worktree-jump-palette-empty-state'

const RESULT_KEYS = new Set(['Enter', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'])

export function WorktreeJumpPaletteSurface({
  controller,
  resultsReady,
  revealResultsNow,
  host
}: {
  controller: WorktreeJumpPaletteController
  resultsReady: boolean
  revealResultsNow: () => void
  host?: WorktreeJumpPaletteHostBridge
}): React.JSX.Element {
  const t = useTranslate()
  const filterMenuRef = useRef<PaletteFilterMenuHandle>(null)
  const {
    listRef,
    inputRef,
    selectionMovedByUserRef,
    commandSelectedItemId,
    taskItems,
    isLoading,
    selectableItems,
    showCreateAction,
    taskSearchPending,
    botScope,
    registerOpenFilterMenu,
    filterMenuOpen,
    setFilterMenuOpen,
    listedDomainReadiness,
    handleSelectTask,
    deferredQuery,
    query,
    emojiInput,
    handleCommandSelectionChange
  } = controller
  const keyboardSelectionReveal = usePaletteKeyboardSelectionReveal(listRef, commandSelectedItemId)
  const selectedTask = taskItems.find((item) => item.id === commandSelectedItemId)
  const modKey = navigator.userAgent.includes('Mac') ? '⌘' : 'Ctrl'
  const emptyState = getWorktreeJumpPaletteEmptyState(controller, t)
  const resultCount = getWorktreeJumpPaletteResultCount(controller)
  const showLoadingSkeleton =
    !resultsReady || (isLoading && selectableItems.length === 0 && !showCreateAction)
  const noLocalResults = selectableItems.length === 0 && !showCreateAction
  // Task sources may still answer: say so now instead of implying nothing matched.
  const awaitingTaskResults = resultCount === 0 && taskSearchPending
  const { scoped, botsEnabled, enterBotScope, leaveBotScope } = botScope
  const scopeHintId = 'worktree-jump-palette-bot-scope-hint'
  const placeholder = scoped
    ? t('bots.palette.scopedPlaceholder', 'Search bots...')
    : t('auto.components.WorktreeJumpPalette.4ee378034d', 'Jump to...')

  const openFilterMenu = useCallback(
    (queuedCommands?: readonly CmdJQueuedCommand[]) =>
      Boolean(filterMenuRef.current?.open(queuedCommands)),
    []
  )
  useEffect(() => {
    registerOpenFilterMenu(openFilterMenu)
    return () => registerOpenFilterMenu(null)
  }, [openFilterMenu, registerOpenFilterMenu])

  const shouldGateAutoEnterOnDomain = useCallback(
    () =>
      !selectionMovedByUserRef.current &&
      (listedDomainReadiness === 'loading' || listedDomainReadiness === 'failed'),
    [listedDomainReadiness, selectionMovedByUserRef]
  )

  const handleCommandKeyDownCapture = useCallback(
    (event: React.KeyboardEvent) => {
      if (isImeCompositionKeyDown(event)) {
        return
      }
      // Ctrl/Cmd chords include cmdk's Ctrl+N/J/P/K list navigation.
      if (!resultsReady && (RESULT_KEYS.has(event.key) || event.ctrlKey || event.metaKey)) {
        revealResultsNow()
      }
      const isModEnter =
        event.key === 'Enter' &&
        (navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey)
      const isPlainEnter =
        event.key === 'Enter' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      if ((isPlainEnter || isModEnter) && shouldGateAutoEnterOnDomain()) {
        event.preventDefault()
        event.stopPropagation()
        enqueueCmdJCommand({ kind: 'activate', modKey: isModEnter, waitingForDomain: true })
        return
      }
      if (selectedTask && isModEnter) {
        event.preventDefault()
        event.stopPropagation()
        handleSelectTask(selectedTask.result, true)
        return
      }
      const isVimListNav =
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        (['n', 'j', 'p', 'k'].includes(event.key.toLowerCase()) ||
          nonLatinCmdkVimLetter(event) !== null)
      if (
        isVimListNav ||
        (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key) &&
          !(event.target instanceof HTMLInputElement && isCommandInputCaretKey(event)))
      ) {
        selectionMovedByUserRef.current = true
      }
    },
    [
      handleSelectTask,
      resultsReady,
      revealResultsNow,
      selectedTask,
      selectionMovedByUserRef,
      shouldGateAutoEnterOnDomain
    ]
  )

  const hostSetSelectedItemId = host?.setCommandSelectedItemId
  const hostSetBodyDelegate = host?.setBodyDelegate
  // Keep the persistent host shell synced with live selection and command handlers when hosted above Suspense.
  useLayoutEffect(() => {
    hostSetSelectedItemId?.(commandSelectedItemId)
  }, [commandSelectedItemId, hostSetSelectedItemId])

  useLayoutEffect(() => {
    if (!hostSetBodyDelegate) {
      return
    }
    hostSetBodyDelegate({
      resultsReady,
      isQuerySettled: deferredQuery === query,
      filterMenuOpen,
      shouldGateAutoEnterOnDomain,
      onCommandKeyDown: keyboardSelectionReveal.onKeyDown,
      onCommandKeyDownCapture: handleCommandKeyDownCapture,
      onInputValueChange: emojiInput.handleValueChange,
      onInputSyncCursor: emojiInput.syncCursor,
      onInputKeyDown: emojiInput.handleKeyDown,
      openFilterMenu,
      enterBotScope,
      leaveBotScope,
      revealResultsNow,
      onCommandSelectionChange: handleCommandSelectionChange
    })
    return () => {
      hostSetBodyDelegate(null)
    }
  }, [
    deferredQuery,
    emojiInput.handleKeyDown,
    emojiInput.handleValueChange,
    emojiInput.syncCursor,
    enterBotScope,
    filterMenuOpen,
    handleCommandKeyDownCapture,
    handleCommandSelectionChange,
    hostSetBodyDelegate,
    keyboardSelectionReveal.onKeyDown,
    leaveBotScope,
    openFilterMenu,
    query,
    resultsReady,
    revealResultsNow,
    shouldGateAutoEnterOnDomain
  ])

  const filterMenuNode = (
    <PaletteFilterMenu
      ref={filterMenuRef}
      model={controller.filterModel}
      filter={controller.filter}
      onFilterChange={controller.setFilter}
      onOpenChange={setFilterMenuOpen}
      onRequestInputFocus={controller.focusPaletteInput}
      portalContainer={controller.dialogElement}
      pausedReason={
        scoped ? t('bots.palette.filtersPaused', 'Filters apply to workspaces, not bots') : null
      }
    />
  )

  const bodyNodes = (
    <>
      <WorkspaceEmojiSuggestionPopover
        anchorRef={inputRef}
        open={emojiInput.open}
        commandValue={emojiInput.commandValue}
        heading={t('auto.components.new.workspace.SmartWorkspaceNameField.emoji', 'Emoji')}
        suggestions={emojiInput.suggestions}
        onCommandValueChange={emojiInput.onCommandValueChange}
        onSelect={emojiInput.selectSuggestion}
        onOpenChange={(open) => !open && emojiInput.close()}
        portalContainer={controller.dialogElement}
        side="bottom"
        contentClassName="w-80"
      />
      {/* Paused while showing only bots, so nothing here can edit a filter that isn't applied. */}
      {scoped ? null : (
        <PaletteFilterChips
          model={controller.filterModel}
          filter={controller.filter}
          onFilterChange={controller.setFilter}
        />
      )}
      {listedDomainReadiness === 'failed' ? (
        <div
          role="status"
          className="mx-3 mt-1.5 rounded-md border border-border/60 bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground"
        >
          {t(
            'worktreeJumpPalette.domainLookupFailed',
            'Could not verify domain. Enter an http:// or https:// URL.'
          )}
        </div>
      ) : null}
      <CommandList
        ref={listRef}
        variant="palette"
        animateHeight
        aria-busy={showLoadingSkeleton || undefined}
        onPointerMoveCapture={keyboardSelectionReveal.onPointerMove}
        onPointerDownCapture={() => {
          clearPendingCmdJCommands()
          selectionMovedByUserRef.current = true
        }}
        className="h-[min(calc(var(--cmdk-list-height,388px)+18px),600px,calc(100vh-14rem))] max-h-[min(600px,calc(100vh-14rem))]"
      >
        {/* The opening frame paints input + skeleton; results glide in once ready. */}
        {showLoadingSkeleton ? (
          <WorktreeJumpPaletteLoadingSkeleton />
        ) : noLocalResults && awaitingTaskResults ? null : noLocalResults ? (
          <CommandEmpty className="py-0">
            <PaletteState title={emptyState.title} subtitle={emptyState.subtitle} />
          </CommandEmpty>
        ) : (
          <>
            {controller.botScopeNote ? (
              <div className="mx-0.5 mt-2 px-3 py-1.5 text-[12px] text-muted-foreground">
                {controller.botScopeNote}
              </div>
            ) : null}
            {controller.listEntries.map((entry, index) => (
              <WorktreeJumpPaletteEntry
                key={controller.listEntryRenderKeys[index] ?? entry.id}
                entry={entry}
                renderKey={controller.listEntryRenderKeys[index] ?? entry.id}
                controller={controller}
              />
            ))}
          </>
        )}
        <WorktreeJumpPaletteTaskSearchStatus
          loading={controller.taskSearchLoading || (!showLoadingSkeleton && awaitingTaskResults)}
          failures={controller.taskSearchFailures}
          onRetry={controller.retryTaskSearch}
        />
      </CommandList>
      <WorktreeJumpPaletteFooter
        controller={controller}
        selectedTask={Boolean(selectedTask)}
        modKey={modKey}
        showLoadingSkeleton={showLoadingSkeleton}
        awaitingTaskResults={awaitingTaskResults}
        resultCount={resultCount}
      />
    </>
  )

  if (host) {
    return (
      <PaletteLiveStatusProvider active={controller.paletteStatusInputsActive}>
        {host.trailingSlotEl ? createPortal(filterMenuNode, host.trailingSlotEl) : null}
        {bodyNodes}
      </PaletteLiveStatusProvider>
    )
  }

  return (
    <TooltipProvider>
      <PaletteLiveStatusProvider active={controller.paletteStatusInputsActive}>
        <CommandDialog
          open={controller.visible}
          onOpenChange={controller.handleOpenChange}
          shouldFilter={false}
          onCloseAutoFocus={controller.handleCloseAutoFocus}
          title={t('auto.components.WorktreeJumpPalette.4ee378034d', 'Jump to...')}
          description={
            botsEnabled
              ? t(
                  'bots.palette.description',
                  'Search bots, chats, terminals, workspaces, tasks, settings, and actions'
                )
              : t(
                  'auto.components.WorktreeJumpPalette.2770f02910',
                  'Search chats, terminals, workspaces, tasks, settings, and actions'
                )
          }
          surface="palette"
          contentClassName="@container/palette top-[min(10%,4rem)] w-[900px] max-w-[96vw] max-h-[min(90vh,calc(100vh-1.5rem))] overflow-hidden"
          commandProps={{
            loop: true,
            value: commandSelectedItemId,
            onValueChange: handleCommandSelectionChange,
            className:
              'jump-palette-command bg-transparent [&_[cmdk-item]]:px-3 [&_[cmdk-item]]:py-2.5',
            onKeyDown: keyboardSelectionReveal.onKeyDown,
            onKeyDownCapture: handleCommandKeyDownCapture
          }}
        >
          <CommandInput
            ref={inputRef}
            variant="palette"
            placeholder={placeholder}
            truncatePlaceholder
            aria-label={scoped ? t('bots.palette.scopedLabel', 'Search bots') : placeholder}
            aria-describedby={botsEnabled && !scoped ? scopeHintId : undefined}
            value={query}
            onValueChange={emojiInput.handleValueChange}
            onClick={(event) => emojiInput.syncCursor(event.currentTarget)}
            onSelect={(event) => emojiInput.syncCursor(event.currentTarget)}
            onKeyDown={(event) => {
              if (emojiInput.handleKeyDown(event)) {
                return
              }
              if (
                event.key === 'Tab' &&
                !event.shiftKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                !isImeCompositionKeyDown(event) &&
                openFilterMenu()
              ) {
                event.preventDefault()
              }
            }}
            wrapperClassName="ml-3 mr-[calc(12px+var(--palette-scrollbar-gutter,0px))] mt-3"
            className="h-12 min-w-0 flex-1"
            leading={
              scoped ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t('bots.palette.chipLabel', 'Bots, show everything')}
                  className="mr-2 inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[12px] font-medium text-foreground hover:bg-accent/80"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => leaveBotScope('')}
                >
                  {t('bots.palette.chip', 'Bots')}
                  <X className="size-3 text-muted-foreground" aria-hidden="true" />
                </button>
              ) : null
            }
            trailing={
              <div ref={controller.setDialogElementFromNode} className="shrink-0">
                {filterMenuNode}
              </div>
            }
          />
          {botsEnabled && !scoped ? (
            <span id={scopeHintId} className="sr-only">
              {t('bots.palette.scopeHint', 'Type @ to show only bots')}
            </span>
          ) : null}
          {bodyNodes}
        </CommandDialog>
      </PaletteLiveStatusProvider>
    </TooltipProvider>
  )
}
