import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useImeTextFieldProps } from '@/lib/text-input/ime/ime-text-field'
import { handleImeOverlayEscape } from '@/lib/text-input/ime/ime-overlay-escape'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ModalBoundary } from '@/app-shell/root-surfaces/app-root-surface-boundaries'
import type { ComposerModalData } from './composer-modal-data'
import {
  isNewWorkspaceComposerModalLoaded,
  loadNewWorkspaceComposerModal,
  NewWorkspaceComposerModal
} from './new-workspace-composer-modal-preload'

export type ColdComposerNameDraft = {
  name: string
  selectionStart: number
  selectionEnd: number
  selectionDirection: 'forward' | 'backward' | 'none'
  touched: boolean
}

export type NewWorkspaceComposerHostedDialog = {
  isSubmissionCancelled: () => boolean
  initialColdDraft: ColdComposerNameDraft | null
  hadLoadingFallback: boolean
  dialogRef: React.RefObject<HTMLDivElement | null>
  escapeInterceptorRef: React.MutableRefObject<(() => boolean) | null>
}

/**
 * Single eager dialog host for Mod+N. Keeps one DialogContent animation and an editable initial
 * name input mounted above Suspense so early typing, paste, and IME composition are never dropped.
 */
export function NewWorkspaceComposerHost(): React.JSX.Element {
  const t = useTranslate()
  const modalData: ComposerModalData | undefined = useAppStoreKey('modalData')
  const closeModal = appStoreActions.closeModal
  const dialogRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const submitCancelledRef = useRef(false)
  const escapeInterceptorRef = useRef<(() => boolean) | null>(null)
  const [moduleReady, setModuleReady] = useState(isNewWorkspaceComposerModalLoaded)
  const [hadLoadingFallback] = useState(() => !isNewWorkspaceComposerModalLoaded())
  const [composing, setComposing] = useState(false)
  const composingCommitTimerRef = useRef<number | null>(null)

  const prefilledName = modalData?.prefilledName ?? ''
  const [coldDraft, setColdDraft] = useState<ColdComposerNameDraft>(() => ({
    name: prefilledName,
    selectionStart: prefilledName.length,
    selectionEnd: prefilledName.length,
    selectionDirection: 'none',
    touched: false
  }))

  const syncDraftFromInput = useCallback((input: HTMLInputElement, touched: boolean): void => {
    const value = input.value
    setColdDraft((previous) => ({
      name: value,
      selectionStart: input.selectionStart ?? value.length,
      selectionEnd: input.selectionEnd ?? value.length,
      selectionDirection: input.selectionDirection ?? 'none',
      touched: previous.touched || touched
    }))
  }, [])

  useEffect(() => {
    if (moduleReady) {
      return
    }
    let active = true
    void loadNewWorkspaceComposerModal().then(() => {
      if (active) {
        setModuleReady(true)
      }
    })
    return () => {
      active = false
    }
  }, [moduleReady])

  useEffect(() => {
    return () => {
      if (composingCommitTimerRef.current !== null) {
        window.clearTimeout(composingCommitTimerRef.current)
      }
    }
  }, [])

  const handleDismiss = useCallback(() => {
    submitCancelledRef.current = true
    closeModal()
  }, [closeModal])
  const isSubmissionCancelled = useCallback(() => submitCancelledRef.current, [])

  const imeProps = useImeTextFieldProps<HTMLInputElement>({
    onCompositionStart: () => {
      if (composingCommitTimerRef.current !== null) {
        window.clearTimeout(composingCommitTimerRef.current)
        composingCommitTimerRef.current = null
      }
      setComposing(true)
    },
    onCompositionEnd: (event) => {
      syncDraftFromInput(event.currentTarget, true)
      // Wait one macrotask so the trailing post-compositionend input event commits before swapping.
      composingCommitTimerRef.current = window.setTimeout(() => {
        composingCommitTimerRef.current = null
        if (inputRef.current) {
          syncDraftFromInput(inputRef.current, true)
        }
        setComposing(false)
      }, 0)
    }
  })

  if (modalData?.directSetup) {
    return (
      <Suspense fallback={null}>
        <ModalBoundary boundaryId="modal.new-workspace-composer" resetKey>
          <NewWorkspaceComposerModal />
        </ModalBoundary>
      </Suspense>
    )
  }

  const showFullBody = moduleReady && !composing
  const initialColdDraft = coldDraft.touched ? coldDraft : null

  return (
    <Dialog open onOpenChange={(open) => !open && handleDismiss()}>
      <DialogContent
        ref={dialogRef}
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
          // Focus the initial editable field immediately whether warm or still loading.
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) {
            getWorkspaceComposerInitialFocusTarget(event.currentTarget)?.focus({
              preventScroll: true
            })
          }
        }}
      >
        {showFullBody ? (
          <Suspense
            fallback={
              <div
                aria-busy="true"
                className="flex min-h-[120px] items-center justify-center py-6 text-muted-foreground"
              >
                <LoadingSpinner className="size-4" />
              </div>
            }
          >
            <ModalBoundary boundaryId="modal.new-workspace-composer" resetKey>
              <NewWorkspaceComposerModal
                hostedDialog={{
                  isSubmissionCancelled,
                  initialColdDraft,
                  hadLoadingFallback,
                  dialogRef,
                  escapeInterceptorRef
                }}
              />
            </ModalBoundary>
          </Suspense>
        ) : (
          <>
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
            <div className="space-y-4 pt-3">
              <div className="min-w-0 space-y-1">
                <label className="block truncate text-xs font-medium text-muted-foreground">
                  {t('auto.components.NewWorkspaceComposerCard.0ee17638fe', 'Workspace name')}{' '}
                  <span className="text-muted-foreground/70">
                    {t('auto.components.NewWorkspaceComposerCard.0c5d6a479c', '[Optional]')}
                  </span>
                </label>
                <input
                  ref={inputRef}
                  data-workspace-name-input="true"
                  value={coldDraft.name}
                  {...imeProps}
                  onChange={(event) => {
                    syncDraftFromInput(event.currentTarget, true)
                  }}
                  onSelect={(event) => syncDraftFromInput(event.currentTarget, false)}
                  placeholder={t(
                    'auto.components.NewWorkspaceComposerCard.0ee17638fe',
                    'Workspace name'
                  )}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
              </div>
              <div
                aria-busy="true"
                className="flex min-h-[84px] items-center justify-center py-4 text-muted-foreground"
              >
                <LoadingSpinner className="size-4" />
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
