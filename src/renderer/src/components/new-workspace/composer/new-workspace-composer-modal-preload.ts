import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store/index'

let loaded = false
let inFlight: Promise<unknown> | null = null

function importComposerModal() {
  const promise = import('./NewWorkspaceComposerModal').then((module) => {
    loaded = true
    return module
  })
  inFlight = promise
  void promise.catch(() => {
    if (inFlight === promise) {
      inFlight = null
    }
  })
  return promise
}

export const NewWorkspaceComposerModal = lazyWithPreload(importComposerModal, {
  reloadKey: 'modal.new-workspace-composer',
  canRecover: () => useAppStore.getState().activeModal === 'new-workspace-composer'
})

export function isNewWorkspaceComposerModalLoaded(): boolean {
  return loaded
}

export function loadNewWorkspaceComposerModal(): Promise<void> {
  if (loaded) {
    return Promise.resolve()
  }
  const current = inFlight ?? importComposerModal()
  return current.then(
    () => undefined,
    () => undefined
  )
}
