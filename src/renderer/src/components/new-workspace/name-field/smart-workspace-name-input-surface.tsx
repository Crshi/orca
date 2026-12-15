import React from 'react'
import { ExternalLink, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WorkspaceEmojiPickerButton } from '@/components/workspace-emoji/WorkspaceEmojiPickerButton'
import { cn } from '@/lib/class-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { SelectionIcon } from '../source-search/smart-workspace-source-row-content'
import { buildSmartWorkspaceNameInputHandlers } from './smart-workspace-name-input-handlers'
import type { SmartWorkspaceNameFieldController } from './use-smart-workspace-name-field-controller'

export function renderSmartWorkspaceSelectedSourcePill(
  controller: SmartWorkspaceNameFieldController,
  t: Translate = translate
): React.JSX.Element | null {
  const {
    selectedSource,
    setSelectedSourceNode,
    onClearSelectedSource,
    cancelLocalInputFocusFrame,
    localInputFocusFrameRef,
    localInputRef,
    openSelectedSource,
    onPlainEnter
  } = controller
  if (!selectedSource) {
    return null
  }
  return (
    <div
      ref={setSelectedSourceNode}
      data-workspace-source-pill="true"
      tabIndex={0}
      aria-keyshortcuts={selectedSource.url ? 'Alt+Enter Backspace Delete' : 'Backspace Delete'}
      onKeyDown={(event) => {
        if (event.currentTarget !== event.target) {
          return
        }
        if (
          (event.key === 'Backspace' || event.key === 'Delete') &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          event.preventDefault()
          onClearSelectedSource()
          cancelLocalInputFocusFrame()
          localInputFocusFrameRef.current = requestAnimationFrame(() => {
            localInputFocusFrameRef.current = null
            localInputRef.current?.focus({ preventScroll: true })
          })
          return
        }
        if (
          event.key === 'Enter' &&
          event.altKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          selectedSource.url
        ) {
          event.preventDefault()
          openSelectedSource()
          return
        }
        if (
          event.key !== 'Enter' ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return
        }
        event.preventDefault()
        onPlainEnter?.()
      }}
      className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-sm shadow-xs outline-none focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30"
    >
      <SelectionIcon kind={selectedSource.kind} />
      <span className="min-w-0 flex-1 truncate font-medium leading-none text-foreground">
        {selectedSource.label}
      </span>
      {selectedSource.url ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              tabIndex={-1}
              onClick={openSelectedSource}
              className="size-6 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
              aria-label={t(
                'auto.components.new.workspace.SmartWorkspaceNameField.2c69728c2a',
                'Open link in browser'
              )}
            >
              <ExternalLink className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>
            {t(
              'auto.components.new.workspace.SmartWorkspaceNameField.370a1faf67',
              'Open in browser'
            )}
          </TooltipContent>
        </Tooltip>
      ) : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            tabIndex={-1}
            onClick={onClearSelectedSource}
            className="size-6 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
            aria-label={t(
              'auto.components.new.workspace.SmartWorkspaceNameField.7199ff19c7',
              'Clear selected source'
            )}
          >
            <X className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {t('auto.components.new.workspace.SmartWorkspaceNameField.0c9e668e3a', 'Clear')}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

export function renderSmartWorkspaceNameInput(
  controller: SmartWorkspaceNameFieldController,
  t: Translate = translate
): React.JSX.Element {
  const {
    selectedSource,
    nameInputFocusRing,
    localInputRef,
    inputId,
    ActiveInputIcon,
    showSearchSpinner,
    mode,
    setInputNode,
    value,
    disabled,
    jiraSource,
    placeholder,
    jiraStatusId,
    linearStatusId,
    unresolvedLinearUrlIntent,
    handleEmojiPickerOpenChange,
    handleEmojiPickerValueChange
  } = controller
  // Emoji only make sense where the user types a name, not a search query.
  const showEmojiPickerButton = mode === 'smart' || mode === 'text'

  if (selectedSource) {
    const pill = renderSmartWorkspaceSelectedSourcePill(controller, t)
    if (pill) {
      return pill
    }
  }

  const handlers = buildSmartWorkspaceNameInputHandlers(controller)

  return (
    <>
      <ActiveInputIcon
        className={cn(
          'pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground',
          showSearchSpinner && mode !== 'text' && 'animate-spin'
        )}
      />
      <Input
        id={inputId}
        ref={setInputNode}
        data-workspace-name-input="true"
        value={value}
        focusFeedback={nameInputFocusRing.focusFeedback}
        onPointerDown={handlers.onPointerDown}
        onClick={handlers.onClick}
        onChange={handlers.onChange}
        onPaste={handlers.onPaste}
        onFocus={handlers.onFocus}
        onBlur={handlers.onBlur}
        onKeyDown={handlers.onKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        aria-busy={(jiraSource.intent && jiraSource.loading) || unresolvedLinearUrlIntent}
        aria-describedby={
          jiraSource.intent ? jiraStatusId : unresolvedLinearUrlIntent ? linearStatusId : undefined
        }
        adornment={showEmojiPickerButton ? 'trailing' : 'none'}
        className="h-9 bg-background pl-8 text-sm"
      />
      {showEmojiPickerButton ? (
        <WorkspaceEmojiPickerButton
          className="absolute top-1/2 right-1.5 -translate-y-1/2"
          disabled={disabled}
          skipTabStop
          inputRef={localInputRef}
          onOpenChange={handleEmojiPickerOpenChange}
          onValueChange={handleEmojiPickerValueChange}
        />
      ) : null}
    </>
  )
}
