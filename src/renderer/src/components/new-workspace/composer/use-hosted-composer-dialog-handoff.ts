import { useEffect, useLayoutEffect, useRef } from 'react'
import { dismissVisibleSparsePresetEditor } from '@/components/sparse/sparse-preset-draft'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'
import type { ColdComposerNameDraft } from './NewWorkspaceComposerLoadingFallback'

/** Connects a hosted composer body to its eager dialog shell for Escape handling and cold draft focus handoff. */
export function useHostedComposerDialogHandoff(params: {
  composerRef: React.RefObject<HTMLDivElement | null>
  nameInputRef: React.RefObject<HTMLInputElement | null>
  hostedDialogRef: React.RefObject<HTMLDivElement | null> | undefined
  escapeInterceptorRef: React.MutableRefObject<(() => boolean) | null> | undefined
  initialColdDraft: ColdComposerNameDraft | null
  hadLoadingFallback: boolean
}): void {
  const {
    composerRef,
    nameInputRef,
    hostedDialogRef,
    escapeInterceptorRef,
    initialColdDraft,
    hadLoadingFallback
  } = params
  useEffect(() => {
    if (!escapeInterceptorRef) {
      return
    }
    escapeInterceptorRef.current = () => dismissVisibleSparsePresetEditor(composerRef.current)
    return () => {
      escapeInterceptorRef.current = null
    }
  }, [composerRef, escapeInterceptorRef])

  const restoredColdDraftRef = useRef(false)
  useLayoutEffect(() => {
    if (restoredColdDraftRef.current || (!initialColdDraft && !hadLoadingFallback)) {
      return
    }
    restoredColdDraftRef.current = true
    const input = nameInputRef.current
    if (initialColdDraft && input) {
      input.focus({ preventScroll: true })
      const start = Math.min(initialColdDraft.selectionStart, input.value.length)
      const end = Math.min(initialColdDraft.selectionEnd, input.value.length)
      input.setSelectionRange(start, end, initialColdDraft.selectionDirection)
      return
    }
    const dialogRoot = hostedDialogRef?.current ?? composerRef.current
    if (dialogRoot) {
      getWorkspaceComposerInitialFocusTarget(dialogRoot)?.focus({ preventScroll: true })
    }
  }, [composerRef, hadLoadingFallback, hostedDialogRef, initialColdDraft, nameInputRef])
}
