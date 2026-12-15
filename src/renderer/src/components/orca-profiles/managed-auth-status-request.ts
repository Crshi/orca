import { useSyncExternalStore } from 'react'
import { appStoreActions } from '@/store/actions'
import type { OrcaProfileAuthStatus } from '../../../../shared/orca-profiles/orca-profiles'

let pendingAuthStatusRequest: Promise<OrcaProfileAuthStatus | null> | null = null
let retryingAuthStatus = false
const retryListeners = new Set<() => void>()

function emitRetryChange(): void {
  for (const listener of retryListeners) {
    listener()
  }
}

function subscribeRetry(listener: () => void): () => void {
  retryListeners.add(listener)
  return () => {
    retryListeners.delete(listener)
  }
}

function getRetryingSnapshot(): boolean {
  return retryingAuthStatus
}

/** Shares one in-flight managed auth status IPC between the eager host and the lazy gate. */
export function ensureManagedAuthStatusRequest(options?: {
  retry?: boolean
}): Promise<OrcaProfileAuthStatus | null> {
  if (options?.retry && !retryingAuthStatus) {
    retryingAuthStatus = true
    emitRetryChange()
  }
  if (!pendingAuthStatusRequest) {
    pendingAuthStatusRequest = appStoreActions.fetchOrcaProfileAuthStatus().finally(() => {
      pendingAuthStatusRequest = null
      if (retryingAuthStatus) {
        retryingAuthStatus = false
        emitRetryChange()
      }
    })
  }
  return pendingAuthStatusRequest
}

export function useManagedAuthStatusRetry(): {
  retrying: boolean
  retry: () => void
} {
  const retrying = useSyncExternalStore(subscribeRetry, getRetryingSnapshot, getRetryingSnapshot)
  return {
    retrying,
    retry: () => {
      void ensureManagedAuthStatusRequest({ retry: true })
    }
  }
}
