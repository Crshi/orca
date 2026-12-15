import React, {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Button } from '@/components/ui/button'
import { Command } from '@/components/ui/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Popover, PopoverAnchor } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { handleImeOverlayEscape } from '@/lib/text-input/ime/ime-overlay-escape'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ModalBoundary } from '@/app-shell/root-surfaces/app-root-surface-boundaries'
import type { ComposerModalData } from './composer-modal-data'
import {
  sameHostedComposerNameInputState,
  sameHostedComposerRootState,
  type HostedComposerNameInputHandlers,
  type HostedComposerNameInputState,
  type HostedComposerRootHandlers,
  type HostedComposerRootState,
  type HostedComposerSlots,
  type NewWorkspaceComposerHostedDialog
} from './hosted-composer-dialog-bridge'
import {
  isNewWorkspaceComposerModalLoaded,
  loadNewWorkspaceComposerModal,
  NewWorkspaceComposerModal
} from './new-workspace-composer-modal-preload'

export type { NewWorkspaceComposerHostedDialog }

/**
 * Single eager dialog host for Mod+N. Keeps ONE persistent DialogContent and ONE persistent native
 * <Input> mounted through chunk loading, retry, IME composition, and full composer rendering so
 * early typing, native undo, selection, and focus ownership are never disrupted.
 */
export function NewWorkspaceComposerHost(): React.JSX.Element {
  const t = useTranslate()
  const modalData: ComposerModalData | undefined = useAppStoreKey('modalData')
  const closeModal = appStoreActions.closeModal
  const persistentInputRef = useRef<HTMLInputElement | null>(null)
  const submitCancelledRef = useRef(false)
  const escapeInterceptorRef = useRef<(() => boolean) | null>(null)
  const nameInputHandlersRef = useRef<HostedComposerNameInputHandlers | null>(null)
  const rootHandlersRef = useRef<HostedComposerRootHandlers | null>(null)

  const composerRootRef = useRef<HTMLDivElement | null>(null)
  const headerSlotRef = useRef<HTMLDivElement | null>(null)
  const beforeNameSlotRef = useRef<HTMLDivElement | null>(null)
  const nameLeadingSlotRef = useRef<HTMLDivElement | null>(null)
  const nameTrailingSlotRef = useRef<HTMLDivElement | null>(null)
  const nameSelectedSourceSlotRef = useRef<HTMLDivElement | null>(null)
  const namePopoverResultsSlotRef = useRef<HTMLDivElement | null>(null)
  const afterNameSlotRef = useRef<HTMLDivElement | null>(null)
  const footerSlotRef = useRef<HTMLDivElement | null>(null)

  const [slots, setSlots] = useState<HostedComposerSlots | null>(null)
  const [moduleReady, setModuleReady] = useState(isNewWorkspaceComposerModalLoaded)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [coldName, setColdName] = useState(() => modalData?.prefilledName ?? '')
  const [nameInputState, setNameInputState] = useState<HostedComposerNameInputState | null>(null)
  const [rootState, setRootState] = useState<HostedComposerRootState | null>(null)

  const syncNameInputState = useCallback((next: HostedComposerNameInputState | null): void => {
    setNameInputState((prev) => (sameHostedComposerNameInputState(prev, next) ? prev : next))
  }, [])
  const setNameInputHandlers = useCallback(
    (handlers: HostedComposerNameInputHandlers | null): void => {
      nameInputHandlersRef.current = handlers
    },
    []
  )
  const syncRootState = useCallback((next: HostedComposerRootState | null): void => {
    setRootState((prev) => (sameHostedComposerRootState(prev, next) ? prev : next))
  }, [])
  const setRootHandlers = useCallback((handlers: HostedComposerRootHandlers | null): void => {
    rootHandlersRef.current = handlers
  }, [])

  useLayoutEffect(() => {
    if (
      composerRootRef.current &&
      headerSlotRef.current &&
      beforeNameSlotRef.current &&
      nameLeadingSlotRef.current &&
      nameTrailingSlotRef.current &&
      nameSelectedSourceSlotRef.current &&
      namePopoverResultsSlotRef.current &&
      afterNameSlotRef.current &&
      footerSlotRef.current
    ) {
      setSlots({
        composerRoot: composerRootRef.current,
        header: headerSlotRef.current,
        beforeName: beforeNameSlotRef.current,
        nameLeading: nameLeadingSlotRef.current,
        nameTrailing: nameTrailingSlotRef.current,
        nameSelectedSource: nameSelectedSourceSlotRef.current,
        namePopoverResults: namePopoverResultsSlotRef.current,
        afterName: afterNameSlotRef.current,
        footer: footerSlotRef.current
      })
    }
  }, [modalData?.directSetup])

  useEffect(() => {
    if (modalData?.directSetup || moduleReady) {
      return
    }
    let active = true
    void loadNewWorkspaceComposerModal().then(
      () => {
        if (active) {
          setLoadFailed(false)
          setModuleReady(true)
        }
      },
      () => {
        if (active) {
          setLoadFailed(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [loadAttempt, modalData?.directSetup, moduleReady])

  const handleDismiss = useCallback(() => {
    submitCancelledRef.current = true
    closeModal()
  }, [closeModal])
  const isSubmissionCancelled = useCallback(() => submitCancelledRef.current, [])
  const getColdName = useCallback(() => persistentInputRef.current?.value ?? coldName, [coldName])

  const hostedDialog = useMemo<NewWorkspaceComposerHostedDialog | null>(
    () =>
      slots
        ? {
            isSubmissionCancelled,
            getColdName,
            persistentInputRef,
            slots,
            syncNameInputState,
            setNameInputHandlers,
            syncRootState,
            setRootHandlers,
            escapeInterceptorRef
          }
        : null,
    [
      getColdName,
      isSubmissionCancelled,
      setNameInputHandlers,
      setRootHandlers,
      slots,
      syncNameInputState,
      syncRootState
    ]
  )

  if (modalData?.directSetup) {
    return (
      <Suspense fallback={null}>
        <ModalBoundary boundaryId="modal.new-workspace-composer" resetKey>
          <NewWorkspaceComposerModal />
        </ModalBoundary>
      </Suspense>
    )
  }

  const hasBoundModal = nameInputState !== null

  return (
    <Dialog open onOpenChange={(open) => !open && handleDismiss()}>
      <DialogContent
        className="flex max-h-[min(85vh,720px)] flex-col overflow-hidden sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          handleImeOverlayEscape(event)
          if (event.defaultPrevented) {
            return
          }
          if (escapeInterceptorRef.current?.()) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => {
          // Focus the initial editable field once on open; never steal focus later on chunk resolution.
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) {
            getWorkspaceComposerInitialFocusTarget(event.currentTarget)?.focus({
              preventScroll: true
            })
          }
        }}
      >
        <div ref={headerSlotRef}>
          {!hasBoundModal ? (
            <DialogHeader className="gap-1">
              <DialogTitle className="text-base font-semibold">
                {t('auto.components.NewWorkspaceComposerModal.createWorkspace', 'Create workspace')}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t(
                  'components.newWorkspace.createDescription',
                  'Choose the project and workspace name. Select an agent if you want to start one.'
                )}
              </DialogDescription>
            </DialogHeader>
          ) : null}
        </div>

        <div
          ref={composerRootRef}
          data-workspace-composer-root="true"
          data-workspace-composer-kind={rootState?.workspaceComposerKind ?? 'git'}
          data-sparse-preset-editing={rootState?.sparseHasUnsavedChanges ? 'true' : undefined}
          onDragEnter={(event) => rootHandlersRef.current?.onDragEnter(event)}
          onDragLeave={(event) => rootHandlersRef.current?.onDragLeave(event)}
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col gap-1 rounded-md transition',
            rootState?.showDropRing && 'ring-2 ring-ring/30'
          )}
        >
          <div className="-mx-2 flex-1 min-h-0 min-w-0 overflow-y-auto px-2 pb-1 pt-3 scrollbar-sleek">
            <div ref={beforeNameSlotRef} className={cn(!hasBoundModal && 'mb-1')}>
              {!hasBoundModal ? (
                <label className="block truncate text-xs font-medium text-muted-foreground">
                  {t('auto.components.NewWorkspaceComposerCard.0ee17638fe', 'Workspace name')}{' '}
                  <span className="text-muted-foreground/70">
                    {t('auto.components.NewWorkspaceComposerCard.0c5d6a479c', '[Optional]')}
                  </span>
                </label>
              ) : null}
            </div>

            <Popover
              open={nameInputState?.popoverOpen ?? false}
              onOpenChange={(open) => nameInputHandlersRef.current?.onPopoverOpenChange(open)}
            >
              <Command
                value={nameInputState?.commandValue ?? ''}
                onValueChange={(value) => nameInputHandlersRef.current?.onCommandValueChange(value)}
                shouldFilter={false}
                className="overflow-visible"
              >
                <PopoverAnchor asChild>
                  <div className="relative min-w-0">
                    <div ref={nameLeadingSlotRef} />
                    <Input
                      ref={persistentInputRef}
                      id={nameInputState?.id}
                      data-workspace-name-input="true"
                      surface="background"
                      inset={hasBoundModal ? 'leadingIcon' : 'default'}
                      value={nameInputState ? nameInputState.value : coldName}
                      placeholder={
                        nameInputState
                          ? nameInputState.placeholder
                          : t(
                              'auto.components.NewWorkspaceComposerCard.0ee17638fe',
                              'Workspace name'
                            )
                      }
                      disabled={nameInputState?.disabled ?? false}
                      aria-busy={nameInputState?.ariaBusy}
                      aria-describedby={nameInputState?.ariaDescribedBy}
                      adornment={nameInputState?.adornment ?? 'none'}
                      focusFeedback={nameInputState?.focusFeedback}
                      onPointerDown={(event) => nameInputHandlersRef.current?.onPointerDown(event)}
                      onClick={(event) => nameInputHandlersRef.current?.onClick(event)}
                      onChange={(event) => {
                        if (nameInputHandlersRef.current) {
                          nameInputHandlersRef.current.onChange(event)
                        } else {
                          setColdName(event.target.value)
                        }
                      }}
                      onPaste={(event) => nameInputHandlersRef.current?.onPaste(event)}
                      onFocus={(event) => nameInputHandlersRef.current?.onFocus(event)}
                      onBlur={(event) => nameInputHandlersRef.current?.onBlur(event)}
                      onKeyDown={(event) => nameInputHandlersRef.current?.onKeyDown(event)}
                      className={cn(nameInputState?.hasSelectedSource && 'hidden')}
                    />
                    <div ref={nameTrailingSlotRef} />
                    <div ref={nameSelectedSourceSlotRef} />
                  </div>
                </PopoverAnchor>
                <div ref={namePopoverResultsSlotRef} />
              </Command>
            </Popover>

            <div ref={afterNameSlotRef} />

            {!moduleReady ? (
              loadFailed ? (
                <div
                  role="alert"
                  className="mt-4 flex flex-col items-center justify-center gap-2 rounded-md border border-border/60 bg-muted/30 px-4 py-5 text-center"
                >
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'auto.components.NewWorkspaceComposerHost.loadFailed',
                      'Could not load workspace composer controls.'
                    )}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setLoadFailed(false)
                      setLoadAttempt((attempt) => attempt + 1)
                    }}
                  >
                    {t('auto.components.NewWorkspaceComposerHost.retryLoad', 'Retry')}
                  </Button>
                </div>
              ) : (
                <div
                  aria-busy="true"
                  className="mt-4 flex min-h-[84px] items-center justify-center py-4 text-muted-foreground"
                >
                  <LoadingSpinner className="size-4" />
                </div>
              )
            ) : null}
          </div>

          <div ref={footerSlotRef} />
        </div>

        {moduleReady && hostedDialog ? (
          <ModalBoundary boundaryId="modal.new-workspace-composer" resetKey>
            <NewWorkspaceComposerModal hostedDialog={hostedDialog} />
          </ModalBoundary>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
