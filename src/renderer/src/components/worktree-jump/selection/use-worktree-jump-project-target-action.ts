import { useCallback } from 'react'
import { useAppStore } from '@/store/index'
import { markCmdJSessionSkipRestoreFocus } from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import type { CmdJProjectSearchResult } from '@/components/cmd-j/palette-project-results'
import type { WorktreeJumpPaletteLocalState } from '../state/use-worktree-jump-palette-local-state'

export function useWorktreeJumpProjectTargetAction({
  closeModal,
  focusFallbackSurface,
  previousActiveTabTypeRef,
  previousBrowserFocusTargetRef,
  previousBrowserPageIdRef,
  previousFocusElementRef,
  previousWorktreeIdRef,
  recordFeatureInteraction,
  requestBrowserFocus,
  revealSidebarRow,
  setSelectedItemId,
  skipRestoreFocusRef
}: Pick<
  WorktreeJumpPaletteLocalState,
  | 'previousActiveTabTypeRef'
  | 'previousBrowserFocusTargetRef'
  | 'previousBrowserPageIdRef'
  | 'previousFocusElementRef'
  | 'previousWorktreeIdRef'
  | 'setSelectedItemId'
  | 'skipRestoreFocusRef'
> & {
  closeModal: () => void
  focusFallbackSurface: (preferredElement?: HTMLElement | null) => void
  recordFeatureInteraction: (name: 'cmd-j') => void
  requestBrowserFocus: (req: { pageId: string; target: 'address-bar' | 'webview' }) => void
  revealSidebarRow: (
    rowKey: string,
    options?: { behavior?: 'auto' | 'smooth'; highlight?: boolean }
  ) => void
}): (result: CmdJProjectSearchResult) => void {
  return useCallback(
    (result: CmdJProjectSearchResult) => {
      skipRestoreFocusRef.current = true
      markCmdJSessionSkipRestoreFocus()
      // Why switch: picking a project row explicitly asks to see it in the workspace list.
      useAppStore.getState().setSidebarBody('workspaces')
      revealSidebarRow(result.rowKey, { behavior: 'smooth', highlight: true })
      recordFeatureInteraction('cmd-j')
      closeModal()
      setSelectedItemId('')
      if (previousBrowserFocusTargetRef.current !== null && previousBrowserPageIdRef.current) {
        requestBrowserFocus({
          pageId: previousBrowserPageIdRef.current,
          target: previousBrowserFocusTargetRef.current
        })
        return
      }
      if (previousWorktreeIdRef.current) {
        focusFallbackSurface(previousFocusElementRef.current)
      } else if (previousFocusElementRef.current?.isConnected) {
        previousFocusElementRef.current.focus({ preventScroll: true })
      }
    },
    [
      closeModal,
      focusFallbackSurface,
      previousActiveTabTypeRef,
      previousBrowserFocusTargetRef,
      previousBrowserPageIdRef,
      previousFocusElementRef,
      previousWorktreeIdRef,
      recordFeatureInteraction,
      requestBrowserFocus,
      revealSidebarRow,
      setSelectedItemId,
      skipRestoreFocusRef
    ]
  )
}
