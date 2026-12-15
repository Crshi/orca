import { useEffect } from 'react'
import { dismissVisibleSparsePresetEditor } from '@/components/sparse/sparse-preset-draft'

/** Connects a hosted composer body to its eager dialog shell for Escape handling without moving focus. */
export function useHostedComposerDialogHandoff(params: {
  composerRef: React.RefObject<HTMLDivElement | null>
  escapeInterceptorRef: React.MutableRefObject<(() => boolean) | null> | undefined
}): void {
  const { composerRef, escapeInterceptorRef } = params
  useEffect(() => {
    if (!escapeInterceptorRef) {
      return
    }
    escapeInterceptorRef.current = () => dismissVisibleSparsePresetEditor(composerRef.current)
    return () => {
      escapeInterceptorRef.current = null
    }
  }, [composerRef, escapeInterceptorRef])
}
