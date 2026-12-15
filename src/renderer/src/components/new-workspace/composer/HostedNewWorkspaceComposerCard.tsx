import React, { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import type {
  HostedComposerRootHandlers,
  NewWorkspaceComposerHostedDialog
} from './hosted-composer-dialog-bridge'

/** Portals NewWorkspaceComposerCard sections into the host dialog's persistent layout slots. */
export function HostedNewWorkspaceComposerCard({
  hostedDialog,
  setComposerNode,
  dragHandlers,
  workspaceComposerKind,
  sparseHasUnsavedChanges,
  showDropRing,
  projectSection,
  nameSection,
  afterNameSections,
  footerSection,
  dialogs
}: {
  hostedDialog: NewWorkspaceComposerHostedDialog
  setComposerNode: (node: HTMLDivElement | null) => void
  dragHandlers: HostedComposerRootHandlers
  workspaceComposerKind: 'git' | 'folder'
  sparseHasUnsavedChanges: boolean
  showDropRing: boolean
  projectSection: React.ReactNode
  nameSection: React.ReactNode
  afterNameSections: React.ReactNode
  footerSection: React.ReactNode
  dialogs: React.ReactNode
}): React.JSX.Element {
  const { setRootHandlers, syncRootState, slots } = hostedDialog

  useLayoutEffect(() => {
    setComposerNode(slots.composerRoot)
    return () => {
      setComposerNode(null)
    }
  }, [setComposerNode, slots.composerRoot])

  useLayoutEffect(() => {
    setRootHandlers(dragHandlers)
    syncRootState({
      workspaceComposerKind,
      sparseHasUnsavedChanges,
      showDropRing
    })
  }, [
    dragHandlers,
    setRootHandlers,
    showDropRing,
    sparseHasUnsavedChanges,
    syncRootState,
    workspaceComposerKind
  ])

  useLayoutEffect(() => {
    return () => {
      setRootHandlers(null)
      syncRootState(null)
    }
  }, [setRootHandlers, syncRootState])

  return (
    <>
      {createPortal(<div className="mb-4">{projectSection}</div>, slots.beforeName)}
      {nameSection}
      {createPortal(<div className="mt-4 space-y-4">{afterNameSections}</div>, slots.afterName)}
      {createPortal(footerSection, slots.footer)}
      {dialogs}
    </>
  )
}
