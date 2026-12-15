type GitGraphHistoryDisposer = (tabId: string) => void

let disposer: GitGraphHistoryDisposer | null = null

/** Registers the git-graph controller disposer once that lazy surface loads so boot avoids pulling git-graph code. */
export function registerGitGraphHistoryDisposer(fn: GitGraphHistoryDisposer): void {
  disposer = fn
}

export function disposeRegisteredGitGraphHistory(tabId: string): void {
  disposer?.(tabId)
}
