import type React from 'react'
import type { Input } from '@/components/ui/input'

export type HostedComposerSlots = {
  composerRoot: HTMLDivElement
  header: HTMLDivElement
  beforeName: HTMLDivElement
  nameLeading: HTMLDivElement
  nameTrailing: HTMLDivElement
  nameSelectedSource: HTMLDivElement
  namePopoverResults: HTMLDivElement
  afterName: HTMLDivElement
  footer: HTMLDivElement
}

export type HostedComposerNameInputState = {
  id: string
  value: string
  placeholder: string | undefined
  disabled: boolean
  ariaBusy: boolean
  ariaDescribedBy: string | undefined
  adornment: React.ComponentProps<typeof Input>['adornment']
  focusFeedback: React.ComponentProps<typeof Input>['focusFeedback']
  hasSelectedSource: boolean
  popoverOpen: boolean
  commandValue: string
}

export type HostedComposerNameInputHandlers = {
  onPopoverOpenChange: (open: boolean) => void
  onCommandValueChange: (value: string) => void
  onPointerDown: React.PointerEventHandler<HTMLInputElement>
  onClick: React.MouseEventHandler<HTMLInputElement>
  onChange: React.ChangeEventHandler<HTMLInputElement>
  onPaste: React.ClipboardEventHandler<HTMLInputElement>
  onFocus: React.FocusEventHandler<HTMLInputElement>
  onBlur: React.FocusEventHandler<HTMLInputElement>
  onKeyDown: React.KeyboardEventHandler<HTMLInputElement>
}

export type HostedComposerRootState = {
  workspaceComposerKind: 'git' | 'folder'
  sparseHasUnsavedChanges: boolean
  showDropRing: boolean
}

export type HostedComposerRootHandlers = {
  onDragEnter: React.DragEventHandler<HTMLDivElement>
  onDragLeave: React.DragEventHandler<HTMLDivElement>
}

export type NewWorkspaceComposerHostedDialog = {
  isSubmissionCancelled: () => boolean
  getColdName: () => string
  persistentInputRef: React.RefObject<HTMLInputElement | null>
  slots: HostedComposerSlots
  syncNameInputState: (state: HostedComposerNameInputState | null) => void
  setNameInputHandlers: (handlers: HostedComposerNameInputHandlers | null) => void
  syncRootState: (state: HostedComposerRootState | null) => void
  setRootHandlers: (handlers: HostedComposerRootHandlers | null) => void
  escapeInterceptorRef: React.MutableRefObject<(() => boolean) | null>
}

export function sameHostedComposerNameInputState(
  a: HostedComposerNameInputState | null,
  b: HostedComposerNameInputState | null
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.id === b.id &&
    a.value === b.value &&
    a.placeholder === b.placeholder &&
    a.disabled === b.disabled &&
    a.ariaBusy === b.ariaBusy &&
    a.ariaDescribedBy === b.ariaDescribedBy &&
    a.adornment === b.adornment &&
    a.focusFeedback === b.focusFeedback &&
    a.hasSelectedSource === b.hasSelectedSource &&
    a.popoverOpen === b.popoverOpen &&
    a.commandValue === b.commandValue
  )
}

export function sameHostedComposerRootState(
  a: HostedComposerRootState | null,
  b: HostedComposerRootState | null
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.workspaceComposerKind === b.workspaceComposerKind &&
    a.sparseHasUnsavedChanges === b.sparseHasUnsavedChanges &&
    a.showDropRing === b.showDropRing
  )
}
