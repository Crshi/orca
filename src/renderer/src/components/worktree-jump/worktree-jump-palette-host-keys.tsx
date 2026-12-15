import React, { useEffect } from 'react'
import { CommandList } from '@/components/ui/command'
import { nonLatinCmdkVimLetter } from '@/components/ui/command-vim-keys'
import { useTranslate } from '@/i18n/use-translate'
import {
  clearPendingCmdJCommands,
  type CmdJNavAction
} from '@/lib/workspace/search/palette/cmd-j-row-index-jump'
import { WorktreeJumpPaletteLoadingSkeleton } from './rows/worktree-jump-palette-loading-skeleton'
import type { WorktreeJumpPaletteBodyDelegate } from './worktree-jump-palette-host-bridge'

const BOT_SCOPE_TRIGGERS = new Set(['@', '＠'])

export function resolvePaletteNavAction(event: React.KeyboardEvent): CmdJNavAction | null {
  switch (event.key) {
    case 'ArrowDown':
      return 'next'
    case 'ArrowUp':
      return 'prev'
    case 'Home':
      return 'first'
    case 'End':
      return 'last'
    case 'PageDown':
      return 'page-down'
    case 'PageUp':
      return 'page-up'
    default:
      break
  }
  if (event.ctrlKey && !event.metaKey && !event.altKey) {
    const letter = nonLatinCmdkVimLetter(event) ?? event.key.toLowerCase()
    if (letter === 'n' || letter === 'j') {
      return 'next'
    }
    if (letter === 'p' || letter === 'k') {
      return 'prev'
    }
  }
  return null
}

/** Handles @ / ＠ bot-scope entry and Backspace exit while the lazy palette body is still loading. */
export function useColdPaletteBotScopeListeners(params: {
  visible: boolean
  botsEnabled: boolean
  scope: 'all' | 'bots'
  setScope: React.Dispatch<React.SetStateAction<'all' | 'bots'>>
  setQuery: React.Dispatch<React.SetStateAction<string>>
  inputRef: React.RefObject<HTMLInputElement | null>
  bodyDelegateRef: React.RefObject<WorktreeJumpPaletteBodyDelegate | null>
}): void {
  const { visible, botsEnabled, scope, setScope, setQuery, inputRef, bodyDelegateRef } = params
  useEffect(() => {
    if (!visible) {
      return
    }
    const fieldOf = (event: Event): HTMLInputElement | null => {
      const input = inputRef.current
      return input && event.target === input ? input : null
    }
    let composingFromEmpty = false
    const onBeforeInput = (event: InputEvent): void => {
      if (bodyDelegateRef.current) {
        return
      }
      const input = fieldOf(event)
      if (
        !input ||
        event.isComposing ||
        scope === 'bots' ||
        !botsEnabled ||
        input.value !== '' ||
        event.inputType !== 'insertText' ||
        !BOT_SCOPE_TRIGGERS.has(event.data ?? '')
      ) {
        return
      }
      event.preventDefault()
      setScope('bots')
      setQuery('')
      clearPendingCmdJCommands()
    }
    const onCompositionStart = (event: CompositionEvent): void => {
      if (bodyDelegateRef.current) {
        return
      }
      const input = fieldOf(event)
      composingFromEmpty = input !== null && input.value === '' && scope !== 'bots'
    }
    const onCompositionEnd = (event: CompositionEvent): void => {
      if (bodyDelegateRef.current) {
        composingFromEmpty = false
        return
      }
      if (
        fieldOf(event) &&
        composingFromEmpty &&
        botsEnabled &&
        BOT_SCOPE_TRIGGERS.has(event.data)
      ) {
        setScope('bots')
        setQuery('')
        clearPendingCmdJCommands()
      }
      composingFromEmpty = false
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (bodyDelegateRef.current) {
        return
      }
      const input = fieldOf(event)
      if (
        !input ||
        scope !== 'bots' ||
        event.key !== 'Backspace' ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        input.value !== ''
      ) {
        return
      }
      event.preventDefault()
      setScope('all')
      setQuery('')
      clearPendingCmdJCommands()
    }
    document.addEventListener('beforeinput', onBeforeInput, true)
    document.addEventListener('compositionstart', onCompositionStart, true)
    document.addEventListener('compositionend', onCompositionEnd, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('beforeinput', onBeforeInput, true)
      document.removeEventListener('compositionstart', onCompositionStart, true)
      document.removeEventListener('compositionend', onCompositionEnd, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [bodyDelegateRef, botsEnabled, inputRef, scope, setQuery, setScope, visible])
}

export function WorktreeJumpPaletteBodyFallback(): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <CommandList
        variant="palette"
        animateHeight
        aria-busy="true"
        className="h-[min(calc(var(--cmdk-list-height,388px)+18px),600px,calc(100vh-14rem))] max-h-[min(600px,calc(100vh-14rem))]"
      >
        <WorktreeJumpPaletteLoadingSkeleton />
      </CommandList>
      <div
        data-slot="palette-footer"
        className="flex items-center justify-end border-t border-border/60 py-2.5 pl-[25px] pr-[calc(25px+var(--palette-scrollbar-gutter,0px))] text-[10px] text-muted-foreground/82"
      >
        <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <kbd className="rounded border border-border/60 bg-muted/50 px-1 py-0.5 font-mono text-[10px] leading-none">
              {t('auto.components.WorktreeJumpPalette.f65d992a11', 'Enter')}
            </kbd>
            <span>{t('auto.components.WorktreeJumpPalette.45def60329', 'Open')}</span>
          </span>
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <kbd className="rounded border border-border/60 bg-muted/50 px-1 py-0.5 font-mono text-[10px] leading-none">
              {t('auto.components.WorktreeJumpPalette.66b5a67bee', 'Esc')}
            </kbd>
            <span>{t('auto.components.WorktreeJumpPalette.75499e01d9', 'Close')}</span>
          </span>
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <kbd className="rounded border border-border/60 bg-muted/50 px-1 py-0.5 font-mono text-[10px] leading-none">
              ↑↓
            </kbd>
            <span>{t('auto.components.WorktreeJumpPalette.ac037cfac2', 'Move')}</span>
          </span>
        </div>
      </div>
    </>
  )
}
