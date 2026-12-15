import { useEffect, useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { WorktreePaletteRequestGuard } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import {
  getSharedWorktreePaletteCreateLookupGuard,
  hasPendingCmdJCommands
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { PALETTE_CLOSE_LINGER_MS } from './worktree-jump-palette-model'
import { WorktreeJumpPaletteSurface } from './worktree-jump-palette-surface'
import { useWorktreeJumpPaletteController } from './use-worktree-jump-palette-controller'
import { useResultsReadyAfterOpeningPaint } from './state/use-results-ready-after-opening-paint'
import type { WorktreeJumpPaletteHostBridge } from './worktree-jump-palette-host-bridge'

export default function WorktreeJumpPalette({
  host
}: {
  host?: WorktreeJumpPaletteHostBridge
} = {}): React.JSX.Element | null {
  const storeVisible = useAppStoreKey(
    'activeModal',
    (activeModal) => activeModal === 'worktree-palette'
  )
  const visible = host ? host.visible : storeVisible
  const [standaloneLingering, setStandaloneLingering] = useState(visible)
  useEffect(() => {
    if (host) {
      return
    }
    if (visible) {
      setStandaloneLingering(true)
      return
    }
    const timer = window.setTimeout(() => setStandaloneLingering(false), PALETTE_CLOSE_LINGER_MS)
    return () => window.clearTimeout(timer)
  }, [host, visible])
  const lingering = host ? host.lingering : standaloneLingering
  // Shared above the 300ms close linger so reopening always invalidates an earlier #123 lookup.
  const createLookupGuard = getSharedWorktreePaletteCreateLookupGuard()

  if (!visible && !lingering) {
    return null
  }
  return (
    <WorktreeJumpPaletteContent
      visible={visible}
      lingering={lingering}
      createLookupGuard={createLookupGuard}
      host={host}
    />
  )
}

function WorktreeJumpPaletteContent({
  visible,
  lingering,
  createLookupGuard,
  host
}: {
  visible: boolean
  lingering: boolean
  createLookupGuard: WorktreePaletteRequestGuard
  host?: WorktreeJumpPaletteHostBridge
}): React.JSX.Element {
  // Count the host's already-painted loading skeleton toward results readiness so cold open doesn't delay twice.
  const { resultsReady, revealResultsNow } = useResultsReadyAfterOpeningPaint(
    visible,
    Boolean(host?.skeletonAlreadyPainted) || hasPendingCmdJCommands()
  )
  const controller = useWorktreeJumpPaletteController({
    visible,
    lingering,
    resultsReady,
    revealResultsNow,
    createLookupGuard,
    host
  })
  return (
    <WorktreeJumpPaletteSurface
      controller={controller}
      resultsReady={resultsReady}
      revealResultsNow={revealResultsNow}
      host={host}
    />
  )
}
