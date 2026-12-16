// Project desktop-created tab exceptions into current server-frame groups; keep this outside the record so store slices need no frame-runtime imports.

import { isFrameDrawnServerWorkspace } from '@/runtime/web-session-tabs-sync/frame-drawn/frame-drawn-server-workspace-set'
import { useAppStore } from '@/store/index'
import { mirroredRuntimeEnvironmentIdForWorkspace } from '@/runtime/web-session-tabs-sync/workspace-selection/mirrored-workspace-owner'
import { desktopCreatedServerTabEnvironments } from './desktop-created-server-tabs'
import { drawnChat, provisionalChatHolds } from './provisional-chat-tabs'

/** By tab-bar or entity id. Such a tab moves only within the server's groups: it never splits off. */
export function isDesktopCreatedTabInFrameDrawnServerWorkspace(
  workspace: string,
  id: string
): boolean {
  const state = useAppStore.getState()
  if (!drawnChat(state, workspace, id)) {
    return desktopCreatedServerTabEnvironments(workspace, id).some((environmentId) =>
      isFrameDrawnServerWorkspace(environmentId, workspace)
    )
  }
  const env = mirroredRuntimeEnvironmentIdForWorkspace(state, workspace)
  return (
    !!env &&
    isFrameDrawnServerWorkspace(env, workspace) &&
    !!provisionalChatHolds(env, useAppStore.getState).keepsInMainGroups?.(workspace, id)
  )
}

/** A group's tabs the server's group has too: all but this desktop's own. */
export function serverTabCount(workspace: string, tabOrder: readonly string[]): number {
  return tabOrder.filter((id) => !isDesktopCreatedTabInFrameDrawnServerWorkspace(workspace, id))
    .length
}
