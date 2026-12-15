import { requestBrowserFocus } from '@/components/browser-pane/host-guest/input/browser-focus'
import { resolvePaletteFocusRestoreTarget } from '@/components/cmd-j/palette-focus-restore-target'
import type { WorkspaceVisibleTabType } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'

export type CmdJNavAction = 'next' | 'prev' | 'first' | 'last' | 'page-down' | 'page-up'

export type CmdJQueuedCommand =
  | { kind: 'nav'; action: CmdJNavAction }
  | { kind: 'activate'; modKey: boolean }
  | { kind: 'tab-filter' }
  | { kind: 'row-index-jump'; index: number }

export type CmdJModalSessionSnapshot = {
  previousWorktreeId: string | null
  previousActiveTabType: WorkspaceVisibleTabType
  previousBrowserPageId: string | null
  previousBrowserFocusTarget: 'webview' | 'address-bar'
  previousFocusElement: HTMLElement | null
}

type ModalSessionStateInput = {
  activeWorktreeId?: string | null
  activeTabTypeByWorktree?: Record<string, WorkspaceVisibleTabType | undefined>
  activeBrowserTabIdByWorktree?: Record<string, string | null | undefined>
  browserTabsByWorktree?: Record<
    string,
    readonly { id: string; activePageId?: string | null }[] | undefined
  >
}

const MAX_QUEUED_COMMANDS = 32

let sessionActive = false
let sessionHasQueryOrScope = false
let sessionSkipRestoreFocus = false
let currentSession: CmdJModalSessionSnapshot | null = null
let commandQueue: CmdJQueuedCommand[] = []
let restoreOuterFrame: number | null = null
let restoreInnerFrame: number | null = null
let removeFocusCancelListener: (() => void) | null = null

const queueListeners = new Set<() => void>()
const liveRowIndexListeners = new Set<(index: number) => boolean>()

function notifyQueueListeners(): void {
  for (const listener of queueListeners) {
    listener()
  }
}

export function cancelPendingCmdJFocusRestore(): void {
  if (restoreOuterFrame !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(restoreOuterFrame)
    restoreOuterFrame = null
  }
  if (restoreInnerFrame !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(restoreInnerFrame)
    restoreInnerFrame = null
  }
  removeFocusCancelListener?.()
  removeFocusCancelListener = null
}

function scheduleModalFallbackFocusRestore(preferredTarget: HTMLElement | null): void {
  cancelPendingCmdJFocusRestore()
  if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined') {
    return
  }
  // If another interactive surface claims focus before the restore frame fires, keep the new owner.
  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target
    if (
      target instanceof HTMLElement &&
      target !== document.body &&
      target !== document.documentElement
    ) {
      cancelPendingCmdJFocusRestore()
    }
  }
  document.addEventListener('focusin', onFocusIn, true)
  removeFocusCancelListener = () => {
    document.removeEventListener('focusin', onFocusIn, true)
  }
  restoreOuterFrame = requestAnimationFrame(() => {
    restoreOuterFrame = null
    restoreInnerFrame = requestAnimationFrame(() => {
      restoreInnerFrame = null
      removeFocusCancelListener?.()
      removeFocusCancelListener = null
      resolvePaletteFocusRestoreTarget(preferredTarget)?.focus({ preventScroll: true })
    })
  })
}

/**
 * Starts a Cmd+J/K modal session synchronously at openModal time, capturing the pre-open focus/browser
 * target and opening the single ordered command queue with zero pre-effect gap.
 */
export function beginCmdJModalSession(
  state: ModalSessionStateInput,
  modalData?: Record<string, unknown>
): CmdJModalSessionSnapshot {
  cancelPendingCmdJFocusRestore()
  const activeWorktreeId = state.activeWorktreeId ?? null
  const activeTabType =
    (activeWorktreeId ? state.activeTabTypeByWorktree?.[activeWorktreeId] : undefined) ?? 'terminal'
  const activeBrowserTabId = activeWorktreeId
    ? state.activeBrowserTabIdByWorktree?.[activeWorktreeId]
    : undefined
  const activeBrowserPageId =
    activeWorktreeId && activeTabType === 'browser'
      ? ((state.browserTabsByWorktree?.[activeWorktreeId] ?? []).find(
          (workspace) => workspace.id === activeBrowserTabId
        )?.activePageId ?? null)
      : null
  const activeEl =
    typeof document !== 'undefined' &&
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null
  const browserFocusTarget: 'webview' | 'address-bar' =
    activeTabType === 'browser' &&
    activeEl !== null &&
    activeEl.closest('[data-orca-browser-address-bar="true"]') !== null
      ? 'address-bar'
      : 'webview'

  currentSession = {
    previousWorktreeId: activeWorktreeId,
    previousActiveTabType: activeTabType,
    previousBrowserPageId: activeBrowserPageId,
    previousBrowserFocusTarget: browserFocusTarget,
    previousFocusElement: activeEl
  }
  sessionActive = true
  sessionSkipRestoreFocus = false
  const seed = modalData?.query
  sessionHasQueryOrScope = typeof seed === 'string' && seed.length > 0
  commandQueue = []
  return currentSession
}

export function getCmdJModalSession(): CmdJModalSessionSnapshot | null {
  return currentSession
}

export function markCmdJSessionSkipRestoreFocus(): void {
  sessionSkipRestoreFocus = true
  cancelPendingCmdJFocusRestore()
}

/**
 * Ends the active Cmd+J/K modal session on close or modal eviction. Runs the same focus and browser
 * restoration path for every actual cancellation (Escape, backdrop click, or shortcut toggle).
 */
export function endCmdJModalSession(restoreFocusOnCancel: boolean): void {
  const snapshot = currentSession
  const shouldRestore = restoreFocusOnCancel && sessionActive && !sessionSkipRestoreFocus
  sessionActive = false
  sessionHasQueryOrScope = false
  sessionSkipRestoreFocus = false
  currentSession = null
  commandQueue = []
  notifyQueueListeners()
  if (!shouldRestore || !snapshot) {
    return
  }
  if (snapshot.previousActiveTabType === 'browser' && snapshot.previousBrowserPageId) {
    requestBrowserFocus({
      pageId: snapshot.previousBrowserPageId,
      target: snapshot.previousBrowserFocusTarget
    })
    return
  }
  if (snapshot.previousWorktreeId) {
    scheduleModalFallbackFocusRestore(snapshot.previousFocusElement)
  }
}

export function setCmdJSessionHasQueryOrScope(hasQueryOrScope: boolean): void {
  sessionHasQueryOrScope = hasQueryOrScope
}

export function enqueueCmdJCommand(command: CmdJQueuedCommand): void {
  if (commandQueue.length >= MAX_QUEUED_COMMANDS) {
    commandQueue.shift()
  }
  commandQueue.push(command)
  notifyQueueListeners()
}

export function peekPendingCmdJCommands(): readonly CmdJQueuedCommand[] {
  return commandQueue
}

export function hasPendingCmdJCommands(): boolean {
  return commandQueue.length > 0
}

export function shiftPendingCmdJCommand(): CmdJQueuedCommand | undefined {
  if (commandQueue.length === 0) {
    return undefined
  }
  return commandQueue.shift()
}

export function clearPendingCmdJCommands(): void {
  if (commandQueue.length === 0) {
    return
  }
  commandQueue = []
  notifyQueueListeners()
}

export function subscribeCmdJCommandQueue(listener: () => void): () => void {
  queueListeners.add(listener)
  return () => {
    queueListeners.delete(listener)
  }
}

/**
 * Registers a live handler for immediate digit jumps when results are ready and no queue backlog exists.
 * Returns true if the listener handled the digit immediately, false to fall back to the ordered queue.
 */
export function subscribeCmdJRowIndexJump(listener: (index: number) => boolean | void): () => void {
  const wrapped = (index: number): boolean => listener(index) !== false
  liveRowIndexListeners.add(wrapped)
  return () => {
    liveRowIndexListeners.delete(wrapped)
  }
}

/** Route digit IPC to Cmd+J recents via immediate fast path or the single ordered command queue. */
export function emitCmdJRowIndexJump(index: number): void {
  if (commandQueue.length === 0 && liveRowIndexListeners.size > 0) {
    for (const listener of liveRowIndexListeners) {
      if (listener(index)) {
        return
      }
    }
  }
  if (sessionActive && !sessionHasQueryOrScope) {
    enqueueCmdJCommand({ kind: 'row-index-jump', index })
  }
}
