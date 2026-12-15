import { useEffect, type MutableRefObject, type RefObject } from 'react'
import type { editor } from 'monaco-editor'
import { applyDiffEditorLineNumberOptions } from './diff-editor-line-number-options'
import { syncDiffEditorOriginalWordWrap } from './diff-editor-word-wrap-options'

/** Re-applies diff line-number and word-wrap options whenever side-by-side or wrap settings change. */
export function useDiffViewerOptionSync(params: {
  diffEditorRef: RefObject<editor.IStandaloneDiffEditor | null>
  wordWrapMountFrameRef: MutableRefObject<number>
  lineNumberOptionsSubRef: MutableRefObject<{ dispose: () => void } | null>
  wordWrapOptionsSubRef: MutableRefObject<{ dispose: () => void } | null>
  sideBySide: boolean
  diffWordWrap: boolean | undefined
}): void {
  const {
    diffEditorRef,
    wordWrapMountFrameRef,
    lineNumberOptionsSubRef,
    wordWrapOptionsSubRef,
    sideBySide,
    diffWordWrap
  } = params
  useEffect(() => {
    const cancelPendingFrame = (): void => cancelAnimationFrame(wordWrapMountFrameRef.current)
    cancelPendingFrame()
    const diffEditor = diffEditorRef.current
    if (!diffEditor) {
      return cancelPendingFrame
    }
    lineNumberOptionsSubRef.current?.dispose()
    const lineNumberSub = applyDiffEditorLineNumberOptions(diffEditor, sideBySide)
    lineNumberOptionsSubRef.current = lineNumberSub
    wordWrapOptionsSubRef.current?.dispose()
    const wordWrapSub = syncDiffEditorOriginalWordWrap(diffEditor, diffWordWrap)
    wordWrapOptionsSubRef.current = wordWrapSub
    return () => {
      cancelPendingFrame()
      lineNumberSub.dispose()
      if (lineNumberOptionsSubRef.current === lineNumberSub) {
        lineNumberOptionsSubRef.current = null
      }
      wordWrapSub.dispose()
      if (wordWrapOptionsSubRef.current === wordWrapSub) {
        wordWrapOptionsSubRef.current = null
      }
    }
  }, [
    diffEditorRef,
    diffWordWrap,
    lineNumberOptionsSubRef,
    sideBySide,
    wordWrapMountFrameRef,
    wordWrapOptionsSubRef
  ])
}
