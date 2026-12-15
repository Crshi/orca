import {
  snapshotDiffCommentDraft,
  type CarriedDiffCommentDraft,
  type DraftZoneEntry
} from './diff-comment-view-zone-entry'

/** Runs an inline diff comment submit while keeping its snapshot protected against parking across model swaps. */
export async function runProtectedDiffCommentSubmit(args: {
  entry: DraftZoneEntry
  lineNumber: number
  startLine?: number
  body: string
  createComment: (payload: {
    lineNumber: number
    startLine?: number
    body: string
  }) => Promise<boolean>
  inFlightSubmissions: Map<object, CarriedDiffCommentDraft>
  editorDomNode: Element | null
  isCurrentEntry: () => boolean
  disposeDraftZone: (focusEditor?: boolean) => void
  restoreFailedSubmit: (pending: CarriedDiffCommentDraft) => void
  syncDraftProtection: (node?: Element | null) => void
}): Promise<boolean> {
  const {
    entry,
    lineNumber,
    startLine,
    body,
    createComment,
    inFlightSubmissions,
    editorDomNode,
    isCurrentEntry,
    disposeDraftZone,
    restoreFailedSubmit,
    syncDraftProtection
  } = args
  entry.submitting = true
  const submissionToken = {}
  const submissionSnapshot: CarriedDiffCommentDraft = { ...snapshotDiffCommentDraft(entry), body }
  inFlightSubmissions.set(submissionToken, submissionSnapshot)
  syncDraftProtection(editorDomNode)
  let succeeded = false
  try {
    const result = await createComment({ lineNumber, startLine, body })
    succeeded = result !== false
    return result
  } finally {
    entry.submitting = false
    inFlightSubmissions.delete(submissionToken)
    if (succeeded) {
      if (isCurrentEntry()) {
        disposeDraftZone(entry.domNode.contains(document.activeElement))
      }
    } else if (!isCurrentEntry()) {
      restoreFailedSubmit(submissionSnapshot)
    }
    syncDraftProtection()
  }
}
