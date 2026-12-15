import React, { useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { WorkspaceEmojiPickerButton } from '@/components/workspace-emoji/WorkspaceEmojiPickerButton'
import { WorkspaceEmojiSuggestionPopover } from '@/components/workspace-emoji/WorkspaceEmojiSuggestionPopover'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import type { NewWorkspaceComposerHostedDialog } from '../composer/hosted-composer-dialog-bridge'
import { SmartWorkspaceSourceTabs } from '../source-search/SmartWorkspaceSourceTabs'
import { getJiraSourceStatusMessage } from '../source-search/jira-source-status-message'
import { renderSmartWorkspaceCrossRepoDialog } from './smart-workspace-cross-repo-dialog'
import { buildSmartWorkspaceNameInputHandlers } from './smart-workspace-name-input-handlers'
import { renderSmartWorkspaceSelectedSourcePill } from './smart-workspace-name-input-surface'
import { renderSmartWorkspaceSourceResults } from './smart-workspace-source-results-surface'
import type { SmartWorkspaceNameFieldController } from './use-smart-workspace-name-field-controller'

/** Binds SmartWorkspaceNameField onto the host's persistent native <Input> without unmounting it. */
export function HostedSmartWorkspaceNameField({
  controller,
  hostedDialog,
  beforeNameExtra,
  afterNameExtra,
  t
}: {
  controller: SmartWorkspaceNameFieldController
  hostedDialog: NewWorkspaceComposerHostedDialog
  beforeNameExtra?: React.ReactNode
  afterNameExtra?: React.ReactNode
  t: Translate
}): React.JSX.Element {
  const {
    ActiveInputIcon,
    showSearchSpinner,
    mode,
    disabled,
    selectedSource,
    open,
    resolvedCommandValue,
    value,
    placeholder,
    inputId,
    jiraSource,
    jiraStatusId,
    linearStatusId,
    unresolvedLinearUrlIntent,
    nameInputFocusRing,
    localInputRef,
    setInputNode,
    emojiMenuOpen,
    resolvedEmojiCommandValue,
    emojiSuggestions,
    setEmojiCommandValue,
    handleEmojiSelect,
    setEmojiCursor,
    onOpenJiraSettings,
    handleEmojiPickerOpenChange,
    handleEmojiPickerValueChange
  } = controller
  const showEmojiPickerButton = mode === 'smart' || mode === 'text'
  const handlers = buildSmartWorkspaceNameInputHandlers(controller)
  const popoverOpen = !disabled && open && mode !== 'text' && selectedSource === null
  const ariaBusy = (jiraSource.intent && jiraSource.loading) || unresolvedLinearUrlIntent
  const ariaDescribedBy = jiraSource.intent
    ? jiraStatusId
    : unresolvedLinearUrlIntent
      ? linearStatusId
      : undefined
  const hasSelectedSource = selectedSource !== null

  const { setNameInputHandlers, syncNameInputState } = hostedDialog

  useLayoutEffect(() => {
    setNameInputHandlers(handlers)
    syncNameInputState({
      id: inputId ?? '',
      value,
      placeholder,
      disabled,
      ariaBusy,
      ariaDescribedBy,
      adornment: showEmojiPickerButton ? 'trailing' : 'none',
      focusFeedback: nameInputFocusRing.focusFeedback,
      hasSelectedSource,
      popoverOpen,
      commandValue: resolvedCommandValue
    })
  })

  useLayoutEffect(() => {
    const input = hostedDialog.persistentInputRef.current
    setInputNode(hasSelectedSource ? null : input)
    return () => {
      setInputNode(null)
    }
  }, [hasSelectedSource, hostedDialog.persistentInputRef, setInputNode])

  useLayoutEffect(() => {
    return () => {
      setNameInputHandlers(null)
      syncNameInputState(null)
    }
  }, [setNameInputHandlers, syncNameInputState])

  return (
    <>
      {createPortal(
        <div className="mb-1.5 min-w-0 space-y-1.5">
          {beforeNameExtra}
          {controller.textOnly ? null : (
            <SmartWorkspaceSourceTabs
              model={controller}
              onModeChange={controller.handleModeChange}
              inputRef={controller.localInputRef}
              tabsListRef={controller.tabsListRef}
            />
          )}
        </div>,
        hostedDialog.slots.beforeName
      )}
      {!hasSelectedSource
        ? createPortal(
            <ActiveInputIcon
              className={cn(
                'pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground',
                showSearchSpinner && mode !== 'text' && 'animate-spin'
              )}
            />,
            hostedDialog.slots.nameLeading
          )
        : null}
      {!hasSelectedSource && showEmojiPickerButton
        ? createPortal(
            <WorkspaceEmojiPickerButton
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
              disabled={disabled}
              skipTabStop
              inputRef={localInputRef}
              onOpenChange={handleEmojiPickerOpenChange}
              onValueChange={handleEmojiPickerValueChange}
            />,
            hostedDialog.slots.nameTrailing
          )
        : null}
      {hasSelectedSource
        ? createPortal(
            renderSmartWorkspaceSelectedSourcePill(controller, t),
            hostedDialog.slots.nameSelectedSource
          )
        : null}
      {createPortal(
        renderSmartWorkspaceSourceResults(controller, t),
        hostedDialog.slots.namePopoverResults
      )}
      {createPortal(
        <div className="min-w-0 space-y-1.5 pt-1.5">
          {jiraSource.intent ? (
            <div
              id={jiraStatusId}
              role="status"
              aria-live="polite"
              className={cn(
                'flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground',
                !jiraSource.loading &&
                  !jiraSource.errorKind &&
                  jiraSource.accountChoices.length === 0 &&
                  'sr-only'
              )}
            >
              <span>
                {getJiraSourceStatusMessage(jiraSource, t, controller.jiraRelayedWslMachine)}
              </span>
              {jiraSource.errorKind === 'disconnected' && onOpenJiraSettings ? (
                <Button type="button" variant="link" size="xs" onClick={onOpenJiraSettings}>
                  {t(
                    'auto.components.new.workspace.SmartWorkspaceNameField.openSettings',
                    'Settings'
                  )}
                </Button>
              ) : jiraSource.errorKind === 'read-failed' ? (
                <Button type="button" variant="link" size="xs" onClick={jiraSource.retry}>
                  {t('auto.components.new.workspace.SmartWorkspaceNameField.retryJira', 'Retry')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {unresolvedLinearUrlIntent ? (
            <div id={linearStatusId} role="status" aria-live="polite" className="sr-only">
              {t(
                'auto.components.new.workspace.SmartWorkspaceNameField.loadingLinearIssue',
                'Loading Linear issue…'
              )}
            </div>
          ) : null}
          {afterNameExtra}
          <WorkspaceEmojiSuggestionPopover
            anchorRef={localInputRef}
            open={emojiMenuOpen}
            commandValue={resolvedEmojiCommandValue}
            heading={t('auto.components.new.workspace.SmartWorkspaceNameField.emoji', 'Emoji')}
            suggestions={emojiSuggestions}
            onCommandValueChange={setEmojiCommandValue}
            onSelect={handleEmojiSelect}
            onOpenChange={(next) => {
              if (!next) {
                setEmojiCursor(null)
              }
            }}
          />
          {renderSmartWorkspaceCrossRepoDialog(controller, t)}
        </div>,
        hostedDialog.slots.afterName
      )}
    </>
  )
}
