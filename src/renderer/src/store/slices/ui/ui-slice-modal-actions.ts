import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import { settleEvictedModalData } from './modal-slot-dismissal'
import {
  beginCmdJModalSession,
  endCmdJModalSession
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'

export function createUiModalActions(set: UISliceSet, get: UISliceGet): Partial<UISlice> {
  return {
    activeModal: 'none',
    modalData: {},
    openModal: (modal, data = {}) => {
      if (modal === 'add-repo' || modal === 'create-worktree') {
        get().recordFeatureInteraction?.('workspace-creation')
      }
      const previousModal = get().activeModal
      if (modal === 'worktree-palette') {
        beginCmdJModalSession(get(), data)
      } else if (previousModal === 'worktree-palette') {
        // Another modal is taking focus; end the palette session without restoring prior workspace focus.
        endCmdJModalSession(false)
      }
      const evicted = get().modalData
      set({
        activeModal: modal,
        modalData: data
      })
      settleEvictedModalData(evicted)
    },
    closeModal: () => {
      const closingWorktreePalette = get().activeModal === 'worktree-palette'
      const evicted = get().modalData
      set({ activeModal: 'none', modalData: {} })
      if (closingWorktreePalette) {
        endCmdJModalSession(true)
      }
      settleEvictedModalData(evicted)
    }
  }
}
