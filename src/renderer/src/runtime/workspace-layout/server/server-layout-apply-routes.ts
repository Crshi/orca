// Leaf ownership registry for store-free senders: only paired workspaces currently drawn by server-layout-frames take server intents.

import type { PublishedWorkspaceLayout } from '../../../../../shared/workspace-layout/published-layout/workspace-layout-published'

/** A workspace a server's frames draw, as `layout.apply` reaches that server's main. */
export type ServerLayoutApplyRoute = {
  environmentId: string
  /** A desktop tab id as the server names it; null when its frames hold no such tab. */
  serverTabId: (desktopTabId: string) => string | null
  /** A server tab id under desktop ids. */
  desktopTabId: (serverTabId: string) => string
  /** Draws the workspace from the server's frames again, over whatever the window drew. */
  redraw: () => void
  /** The server's main takes empty-group commands (LAYOUT_EMPTY_GROUPS_CAPABILITY). */
  holdsEmptyGroups?: boolean
  /** Latest server-native published layout for this workspace (used for server entityId lookup). */
  serverLayout?: () => PublishedWorkspaceLayout | undefined
}

/** Whose main answered a layout intent, and whose frames show the answer. */
export type LayoutApplyOrigin = {
  /** The stream key (layout-frame-position.ts) whose frames hold the answer. */
  framesKey: string
  /** A paired server's main took it: the window never makes the change itself. */
  routed: boolean
}

export const LOCAL_LAYOUT_APPLY_ORIGIN: LayoutApplyOrigin = { framesKey: 'local', routed: false }

type RouteProvider = (worktreeId: string) => ServerLayoutApplyRoute | null

const creating = new Map<string, Map<string, () => boolean>>()
const onSettled = new Map<string, (key: string) => void>()
const closed = new Map<string, Set<string>>()

export function beginMirrorBrowserCreate(
  env: string,
  workspace: string,
  page: string,
  staged: () => boolean = () => true
) {
  if (!providers.has(env)) {
    return
  }
  const key = `${env}\0${workspace}`
  const pages = creating.get(key) ?? new Map<string, () => boolean>()
  pages.set(page, staged)
  creating.set(key, pages)
  return () => {
    if (pages.delete(page) && !pages.size) {
      creating.delete(key)
      onSettled.get(env)?.(workspace)
    }
  }
}

export function mirrorBrowserPending(env: string, workspace: string, page?: string) {
  const pages = creating.get(`${env}\0${workspace}`)
  return page ? !!pages?.get(page)?.() || closedMirrorPage(env, workspace, page) : !!pages
}

export function noteClosedMirrorPage(env: string, workspace: string, id: string) {
  const key = `${env}\0${workspace}`
  const ids = closed.get(key) ?? new Set<string>()
  ids.add(id)
  closed.set(key, ids)
}

export function closedMirrorPage(env: string, workspace: string, id: string) {
  return !!closed.get(`${env}\0${workspace}`)?.has(id)
}

export function reconcileClosedMirrorPages(env: string, workspace: string, listed?: Set<string>) {
  const key = `${env}\0${workspace}`
  const ids = closed.get(key)
  if (!ids) {
    return
  }
  for (const id of ids) {
    if (!listed?.has(id)) {
      ids.delete(id)
    }
  }
  if (!ids.size) {
    closed.delete(key)
  }
}

const providers = new Map<string, RouteProvider>()

export function hasServerLayoutStream(environmentId: string): boolean {
  return providers.has(environmentId)
}

export function provideServerLayoutApplyRoutes(
  environmentId: string,
  provider: RouteProvider,
  settled?: (key: string) => void
): () => void {
  providers.set(environmentId, provider)
  if (settled) {
    onSettled.set(environmentId, settled)
  }
  return () => {
    if (providers.get(environmentId) === provider) {
      providers.delete(environmentId)
      onSettled.delete(environmentId)
    }
  }
}

/** Null unless the server's frames draw the workspace now. */
export function serverLayoutApplyRoute(
  environmentId: string,
  worktreeId: string
): ServerLayoutApplyRoute | null {
  return providers.get(environmentId)?.(worktreeId) ?? null
}

/** True when `worktreeId` is currently drawn from a `layout.remoteClient.v1` paired server. */
export function isRemoteClientLayoutWorkspace(environmentId: string, worktreeId: string): boolean {
  return serverLayoutApplyRoute(environmentId, worktreeId) !== null
}

/** Draws a workspace from its server's frames again, over what the window drew; false when no
 *  server's frames draw it now. */
export function redrawServerLayoutWorkspace(environmentId: string, worktreeId: string): boolean {
  const route = serverLayoutApplyRoute(environmentId, worktreeId)
  route?.redraw()
  return route !== null
}
