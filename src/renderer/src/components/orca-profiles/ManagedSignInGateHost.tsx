import { Suspense, useEffect, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { SecuritySurface } from '@/components/ui/security-surface'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ManagedSignInGateStatusError } from './ManagedSignInGateStatusError'

const ManagedSignInGate = lazy(
  () =>
    import('./ManagedSignInGate').then((module) => ({
      default: module.ManagedSignInGate
    })),
  { reloadKey: 'managed-signin-gate' }
)

/**
 * Eager managed-launch host: kicks off auth status fetch immediately and preserves accessible busy
 * and retry recovery states while the full sign-in gate controls load in parallel.
 */
export function ManagedSignInGateHost(): React.JSX.Element {
  const authStatus = useAppStoreKey('orcaProfileAuthStatus')
  const authStatusError = useAppStoreKey('orcaProfileAuthStatusError')
  const fetchAuthStatus = appStoreActions.fetchOrcaProfileAuthStatus
  const [retryingStatus, setRetryingStatus] = useState(false)

  useEffect(() => {
    if (authStatus === null) {
      void fetchAuthStatus()
    }
  }, [authStatus, fetchAuthStatus])

  const loadingFallback =
    authStatus === null &&
    window.api.orcaProfiles?.initialManagedDevice === true &&
    authStatusError ? (
      <ManagedSignInGateStatusError
        contained={false}
        error={authStatusError}
        retrying={retryingStatus}
        onRetry={() => {
          setRetryingStatus(true)
          void fetchAuthStatus().finally(() => {
            setRetryingStatus(false)
          })
        }}
      />
    ) : (
      <SecuritySurface>
        <div
          aria-busy="true"
          data-testid="managed-signin-gate-loading"
          className="fixed inset-0 z-[120] bg-background"
        />
      </SecuritySurface>
    )

  return (
    <Suspense fallback={loadingFallback}>
      <ManagedSignInGate />
    </Suspense>
  )
}
