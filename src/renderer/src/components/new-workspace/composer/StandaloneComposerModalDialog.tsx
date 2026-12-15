import React, { useRef } from 'react'
import { dismissVisibleSparsePresetEditor } from '@/components/sparse/sparse-preset-draft'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'

/** Standalone Dialog wrapper used when NewWorkspaceComposerModal renders outside NewWorkspaceComposerHost (e.g. unit tests). */
export function StandaloneComposerModalDialog({
  onDismiss,
  children
}: {
  onDismiss: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null)

  return (
    <Dialog open onOpenChange={(open) => !open && onDismiss()}>
      <DialogContent
        ref={dialogRef}
        className="flex max-h-[min(85vh,720px)] flex-col overflow-hidden sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (dismissVisibleSparsePresetEditor(dialogRef.current)) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => {
          // Override Radix’s first-tabbable close button with the name/source field for immediate typing.
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) {
            getWorkspaceComposerInitialFocusTarget(event.currentTarget)?.focus({
              preventScroll: true
            })
          }
        }}
      >
        {children}
      </DialogContent>
    </Dialog>
  )
}
