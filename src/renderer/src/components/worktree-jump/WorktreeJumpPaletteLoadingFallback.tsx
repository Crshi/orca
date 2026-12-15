import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { CommandDialog, CommandInput } from '@/components/ui/command'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useBotsEnabled } from '@/lib/bot-catalog'
import { isCommandInputCaretKey } from '@/lib/keyboard/command-input-caret-keys'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import {
  clearPendingCmdJCommands,
  enqueueCmdJCommand,
  hasPendingCmdJCommands,
  removeDomainWaitingCmdJActivates,
  setCmdJSessionHasQueryOrScope
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { appStoreActions } from '@/store/actions'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { ModalBoundary } from '@/app-shell/root-surfaces/app-root-surface-boundaries'
import { WorktreeJumpPalette } from './worktree-jump-palette-preload'
import type {
  WorktreeJumpPaletteBodyDelegate,
  WorktreeJumpPaletteHostBridge
} from './worktree-jump-palette-host-bridge'
import {
  resolvePaletteNavAction,
  useColdPaletteBotScopeListeners,
  WorktreeJumpPaletteBodyFallback
} from './worktree-jump-palette-host-keys'

const PALETTE_CLOSE_LINGER_MS = 300

/**
 * Persistent animated Cmd+J/K shell and native CommandInput mounted above Suspense.
 * Never unmounts the input across chunk load (preserving native IME composition, caret, and undo),
 * retains exit animation even when closed while loading, and feeds one ordered command queue.
 */
export function WorktreeJumpPaletteHost(): React.JSX.Element | null {
  const visible = useAppStoreKey('activeModal', (activeModal) => activeModal === 'worktree-palette')
  const [lingering, setLingering] = useState(visible)
  useEffect(() => {
    if (visible) {
      setLingering(true)
      return
    }
    const timer = window.setTimeout(() => setLingering(false), PALETTE_CLOSE_LINGER_MS)
    return () => window.clearTimeout(timer)
  }, [visible])

  if (!visible && !lingering) {
    return null
  }
  return <WorktreeJumpPaletteHostOpen visible={visible} lingering={lingering} />
}

function WorktreeJumpPaletteHostOpen({
  visible,
  lingering
}: {
  visible: boolean
  lingering: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const closeModal = appStoreActions.closeModal
  const botsEnabled = useBotsEnabled()
  const seededQuery = useAppStoreFields(['activeModal', 'modalData'], (state) => {
    const seed = state.activeModal === 'worktree-palette' ? state.modalData.query : undefined
    return typeof seed === 'string' ? seed : ''
  })

  const [query, setQuery] = useState(seededQuery)
  const [scope, setScope] = useState<'all' | 'bots'>('all')
  const [commandSelectedItemId, setCommandSelectedItemId] = useState('')
  const [dialogElement, setDialogElement] = useState<HTMLElement | null>(null)
  const [trailingSlotEl, setTrailingSlotEl] = useState<HTMLDivElement | null>(null)
  const [skeletonAlreadyPainted, setSkeletonAlreadyPainted] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const isComposingRef = useRef(false)
  const bodyDelegateRef = useRef<WorktreeJumpPaletteBodyDelegate | null>(null)

  const setBodyDelegate = useCallback((delegate: WorktreeJumpPaletteBodyDelegate | null) => {
    bodyDelegateRef.current = delegate
  }, [])

  // Reset input and scope on reopen during the close linger so a fresh open starts clean.
  const [previousVisible, setPreviousVisible] = useState(visible)
  if (previousVisible !== visible) {
    setPreviousVisible(visible)
    if (visible) {
      setQuery(seededQuery)
      setScope('all')
      setCommandSelectedItemId('')
      setSkeletonAlreadyPainted(false)
    }
  }

  // Count the host's first skeleton paint toward results readiness so the lazy body doesn't delay a second time.
  useEffect(() => {
    if (!visible || skeletonAlreadyPainted) {
      return
    }
    let paintTimer = 0
    const frame = window.requestAnimationFrame(() => {
      paintTimer = window.setTimeout(() => {
        if (!bodyDelegateRef.current) {
          setSkeletonAlreadyPainted(true)
        }
      }, 0)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(paintTimer)
    }
  }, [skeletonAlreadyPainted, visible])

  useEffect(() => {
    setCmdJSessionHasQueryOrScope(query.length > 0 || scope === 'bots')
  }, [query.length, scope])

  useColdPaletteBotScopeListeners({
    visible,
    botsEnabled,
    scope,
    setScope,
    setQuery,
    inputRef,
    isComposingRef,
    bodyDelegateRef
  })

  const attachTrailingSlot = useCallback((node: HTMLDivElement | null) => {
    setTrailingSlotEl(node)
    setDialogElement(node?.closest<HTMLElement>('[role="dialog"]') ?? null)
  }, [])

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        closeModal()
      }
    },
    [closeModal]
  )

  const handleCloseAutoFocus = useCallback((event: Event) => {
    event.preventDefault()
  }, [])

  const handleCommandKeyDownCapture = useCallback((event: React.KeyboardEvent) => {
    if (isComposingRef.current || isImeCompositionKeyDown(event)) {
      return
    }
    if (event.target instanceof HTMLInputElement && isCommandInputCaretKey(event)) {
      return
    }

    const delegate = bodyDelegateRef.current
    if (delegate?.filterMenuOpen) {
      return
    }
    const isModEnter =
      event.key === 'Enter' && (navigator.userAgent.includes('Mac') ? event.metaKey : event.ctrlKey)
    const isPlainEnter =
      event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
    const isPlainTab =
      event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
    const navAction = resolvePaletteNavAction(event)

    // Route through the single ordered command queue while loading, before results settle, while a backlog
    // exists, or when automatic Enter must wait for listed-domain classification.
    const mustQueue =
      !delegate || !delegate.resultsReady || !delegate.isQuerySettled || hasPendingCmdJCommands()

    if (mustQueue) {
      if (delegate && !delegate.resultsReady && (navAction || isPlainEnter || isModEnter)) {
        delegate.revealResultsNow()
      }
      if (navAction) {
        event.preventDefault()
        event.stopPropagation()
        // Cancel only automatic Enter intents blocked on async domain classification; preserve cold-open FIFO.
        removeDomainWaitingCmdJActivates()
        enqueueCmdJCommand({ kind: 'nav', action: navAction })
        return
      }
      if (isPlainEnter || isModEnter) {
        event.preventDefault()
        event.stopPropagation()
        enqueueCmdJCommand({ kind: 'activate', modKey: isModEnter })
        return
      }
      if (isPlainTab) {
        event.preventDefault()
        event.stopPropagation()
        enqueueCmdJCommand({ kind: 'tab-filter' })
        return
      }
    } else if ((isPlainEnter || isModEnter) && delegate.shouldGateAutoEnterOnDomain()) {
      event.preventDefault()
      event.stopPropagation()
      enqueueCmdJCommand({ kind: 'activate', modKey: isModEnter, waitingForDomain: true })
      return
    }

    delegate?.onCommandKeyDownCapture(event)
  }, [])

  const scoped = scope === 'bots'
  const scopeHintId = 'worktree-jump-palette-bot-scope-hint'
  const placeholder = scoped
    ? t('bots.palette.scopedPlaceholder', 'Search bots...')
    : t('auto.components.WorktreeJumpPalette.4ee378034d', 'Jump to...')

  const hostBridge = useMemo<WorktreeJumpPaletteHostBridge>(
    () => ({
      visible,
      lingering,
      skeletonAlreadyPainted,
      query,
      setQuery,
      scope,
      setScope,
      inputRef,
      isComposingRef,
      dialogElement,
      setDialogElement,
      trailingSlotEl,
      setCommandSelectedItemId,
      setBodyDelegate
    }),
    [
      dialogElement,
      lingering,
      query,
      scope,
      setBodyDelegate,
      skeletonAlreadyPainted,
      trailingSlotEl,
      visible
    ]
  )

  return (
    <TooltipProvider>
      <CommandDialog
        open={visible}
        onOpenChange={handleOpenChange}
        shouldFilter={false}
        onCloseAutoFocus={handleCloseAutoFocus}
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
          onValueChange: (nextItemId) => {
            setCommandSelectedItemId(nextItemId)
            bodyDelegateRef.current?.onCommandSelectionChange(nextItemId)
          },
          className:
            'jump-palette-command bg-transparent [&_[cmdk-item]]:px-3 [&_[cmdk-item]]:py-2.5',
          onKeyDown: (event) => bodyDelegateRef.current?.onCommandKeyDown(event),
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
          onValueChange={(nextValue) => {
            clearPendingCmdJCommands()
            if (bodyDelegateRef.current) {
              bodyDelegateRef.current.onInputValueChange(nextValue)
            } else {
              setQuery(nextValue)
            }
          }}
          onClick={(event) => bodyDelegateRef.current?.onInputSyncCursor(event.currentTarget)}
          onSelect={(event) => bodyDelegateRef.current?.onInputSyncCursor(event.currentTarget)}
          onKeyDown={(event) => {
            if (bodyDelegateRef.current?.onInputKeyDown(event)) {
              return
            }
            if (
              event.key === 'Tab' &&
              !event.shiftKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              !isImeCompositionKeyDown(event) &&
              bodyDelegateRef.current?.openFilterMenu()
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
                onClick={() => {
                  if (bodyDelegateRef.current) {
                    bodyDelegateRef.current.leaveBotScope('')
                  } else {
                    setScope('all')
                    setQuery('')
                    clearPendingCmdJCommands()
                  }
                }}
              >
                {t('bots.palette.chip', 'Bots')}
                <X className="size-3 text-muted-foreground" aria-hidden="true" />
              </button>
            ) : null
          }
          trailing={<div ref={attachTrailingSlot} className="shrink-0" />}
        />
        {botsEnabled && !scoped ? (
          <span id={scopeHintId} className="sr-only">
            {t('bots.palette.scopeHint', 'Type @ to show only bots')}
          </span>
        ) : null}
        <Suspense fallback={<WorktreeJumpPaletteBodyFallback />}>
          <ModalBoundary boundaryId="modal.worktree-palette" resetKey={visible}>
            <WorktreeJumpPalette host={hostBridge} />
          </ModalBoundary>
        </Suspense>
      </CommandDialog>
    </TooltipProvider>
  )
}
