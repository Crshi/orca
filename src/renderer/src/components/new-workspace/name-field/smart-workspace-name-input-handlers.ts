import type React from 'react'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { isCommandInputCaretKey } from '@/lib/keyboard/command-input-caret-keys'
import { isBlockingJiraUrlIntent } from '../../../../../shared/new-workspace/smart-workspace-source-results'
import { isBlockingLinearUrlIntent } from '../../../../../shared/new-workspace/smart-workspace-linear-intent'
import { replaceCompletedWorkspaceEmojiShortcode } from '@/lib/workspace/display/workspace-emoji-shortcodes'
import { isComposerFieldToFieldFocus } from './smart-workspace-source-popover-focus'
import type { HostedComposerNameInputHandlers } from '../composer/hosted-composer-dialog-bridge'
import type { SmartWorkspaceNameFieldController } from './use-smart-workspace-name-field-controller'

/** Builds shared input/command/popover handlers for both standalone and hosted SmartWorkspaceNameField inputs. */
export function buildSmartWorkspaceNameInputHandlers(
  controller: SmartWorkspaceNameFieldController
): HostedComposerNameInputHandlers {
  const {
    nameInputFocusRing,
    cancelLocalInputFocusFrame,
    mode,
    disabled,
    markSourcePopoverUserEngaged,
    setOpen,
    setEmojiCursor,
    applyEmojiReplacement,
    onValueChange,
    tryOpenSourcePopover,
    tabsListRef,
    emojiMenuOpen,
    emojiSuggestions,
    resolvedEmojiCommandValue,
    setEmojiCommandValue,
    selectedEmojiSuggestion,
    handleEmojiSelect,
    open,
    rows,
    resolvedCommandValue,
    handleSelect,
    jiraSource,
    unresolvedLinearUrlIntent,
    blockingTaskUrlResolution,
    onPlainEnter,
    handleSourcePopoverOpenChange,
    isQueryStale,
    setCommandValue
  } = controller

  return {
    onPopoverOpenChange: handleSourcePopoverOpenChange,
    onCommandValueChange: (next) => {
      if (isQueryStale) {
        return
      }
      setCommandValue(next)
    },
    onPointerDown: () => {
      nameInputFocusRing.onPointerDown()
      if (!disabled && mode !== 'text') {
        markSourcePopoverUserEngaged()
        setOpen(true)
      }
    },
    onClick: (event: React.MouseEvent<HTMLInputElement>) => {
      setEmojiCursor(event.currentTarget.selectionStart)
    },
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value
      const nextCursor = event.target.selectionStart
      const completedEmoji = replaceCompletedWorkspaceEmojiShortcode(nextValue, nextCursor)
      if (completedEmoji) {
        applyEmojiReplacement(completedEmoji)
        return
      }
      // A pending emoji caret frame would otherwise yank the caret back mid-typing.
      cancelLocalInputFocusFrame()
      onValueChange(nextValue)
      setEmojiCursor(nextCursor)
      if (!disabled && mode !== 'text') {
        markSourcePopoverUserEngaged()
        setOpen(true)
      }
    },
    onPaste: (event: React.ClipboardEvent<HTMLInputElement>) => {
      // Pasted issue URLs replace naming intent instead of extending a name fragment.
      const pasted = event.clipboardData.getData('text')
      if (
        !pasted ||
        (!isBlockingJiraUrlIntent(mode, pasted) && !isBlockingLinearUrlIntent(mode, pasted))
      ) {
        return
      }
      event.preventDefault()
      onValueChange(pasted)
      if (!disabled && mode !== 'text') {
        markSourcePopoverUserEngaged()
        setOpen(true)
      }
    },
    onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
      nameInputFocusRing.onFocus()
      // Open results only for field-to-field moves; keep dialog autofocus suppressed.
      if (!isComposerFieldToFieldFocus(event)) {
        setEmojiCursor(event.currentTarget.selectionStart)
        return
      }
      setEmojiCursor(event.currentTarget.selectionStart)
      markSourcePopoverUserEngaged()
      tryOpenSourcePopover()
    },
    onBlur: () => {
      nameInputFocusRing.onBlur()
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      nameInputFocusRing.onKeyDown()
      // Why: the enclosing cmdk root would otherwise take Home/End for list jumps.
      if (isCommandInputCaretKey(event)) {
        event.stopPropagation()
      }
      if (event.key === 'Tab' && event.shiftKey) {
        const activeTrigger = tabsListRef.current?.querySelector<HTMLElement>(
          `[data-smart-name-mode="${mode}"]`
        )
        if (activeTrigger) {
          event.preventDefault()
          activeTrigger.focus()
          return
        }
      }
      if (emojiMenuOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        event.stopPropagation()
        const selectedIndex = emojiSuggestions.findIndex(
          (suggestion) => `emoji:${suggestion.shortcode}` === resolvedEmojiCommandValue
        )
        const direction = event.key === 'ArrowDown' ? 1 : -1
        const nextIndex =
          (selectedIndex + direction + emojiSuggestions.length) % emojiSuggestions.length
        setEmojiCommandValue(`emoji:${emojiSuggestions[nextIndex].shortcode}`)
        return
      }
      if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        // Why: committing an IME candidate must not select a row or move focus.
        if (isImeCompositionKeyDown(event)) {
          return
        }
        if (emojiMenuOpen && selectedEmojiSuggestion) {
          event.preventDefault()
          event.stopPropagation()
          handleEmojiSelect(selectedEmojiSuggestion)
          return
        }
        if (unresolvedLinearUrlIntent || blockingTaskUrlResolution) {
          event.preventDefault()
          return
        }
        if (open && rows.length > 0) {
          const row = rows.find((entry) => entry.value === resolvedCommandValue)
          if (row) {
            event.preventDefault()
            handleSelect(row)
            return
          }
        }
        if (mode === 'jira' || jiraSource.intent) {
          event.preventDefault()
          return
        }
        onPlainEnter?.()
      }
      if (event.key === 'Tab' && !event.shiftKey && emojiMenuOpen && selectedEmojiSuggestion) {
        event.preventDefault()
        event.stopPropagation()
        handleEmojiSelect(selectedEmojiSuggestion)
        return
      }
      if (event.key === 'Escape' && emojiMenuOpen) {
        event.stopPropagation()
        setEmojiCursor(null)
        return
      }
      if (event.key === 'Escape' && open) {
        event.stopPropagation()
        setOpen(false)
      }
    }
  }
}
