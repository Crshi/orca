import type React from 'react'
import { ShortcutKeyCombo } from '../ui/ShortcutKeyCombo'
import { getPaletteFilterSelectionCount } from '@/components/cmd-j/palette-filter'
import { hasPaletteFilterChoices } from '@/components/cmd-j/palette-filter-options'
import { useTranslate } from '@/i18n/use-translate'
import type { WorktreeJumpPaletteController } from './use-worktree-jump-palette-controller'
import { FooterKey } from './rows/worktree-jump-palette-row-content'

export function WorktreeJumpPaletteFooter({
  controller,
  selectedTask,
  modKey,
  showLoadingSkeleton,
  awaitingTaskResults,
  resultCount
}: {
  controller: WorktreeJumpPaletteController
  selectedTask: boolean
  modKey: string
  showLoadingSkeleton: boolean
  awaitingTaskResults: boolean
  resultCount: number
}): React.JSX.Element {
  const t = useTranslate()
  const { scoped, botsEnabled } = controller.botScope
  return (
    <>
      {/* 25px padding + 1px dialog border + list scrollbar gutter = unified right inset with Filter and rows. */}
      <div
        data-slot="palette-footer"
        className="flex items-center justify-end border-t border-border/60 py-2.5 pl-[25px] pr-[calc(25px+var(--palette-scrollbar-gutter,0px))] text-[10px] text-muted-foreground/82"
      >
        {/* Wraps on narrow windows and long translations instead of clipping its first keys. */}
        <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
          {selectedTask ? (
            <span
              data-slot="palette-footer-create-hint"
              className="hidden items-center gap-[3px] whitespace-nowrap @[441px]/palette:inline-flex"
            >
              <ShortcutKeyCombo keys={[modKey, 'Enter']} size="compact" />
              <span>{t('worktreeJumpPalette.taskCreate', 'Create workspace')}</span>
            </span>
          ) : null}
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <FooterKey compact>
              {t('auto.components.WorktreeJumpPalette.f65d992a11', 'Enter')}
            </FooterKey>
            <span>{t('auto.components.WorktreeJumpPalette.45def60329', 'Open')}</span>
          </span>
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <FooterKey compact>
              {t('auto.components.WorktreeJumpPalette.66b5a67bee', 'Esc')}
            </FooterKey>
            <span>{t('auto.components.WorktreeJumpPalette.75499e01d9', 'Close')}</span>
          </span>
          <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
            <FooterKey compact>↑↓</FooterKey>
            <span>{t('auto.components.WorktreeJumpPalette.ac037cfac2', 'Move')}</span>
          </span>
          {scoped ? (
            <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
              <FooterKey compact>⌫</FooterKey>
              <span>{t('bots.palette.showEverything', 'Show everything')}</span>
            </span>
          ) : (
            <>
              {hasPaletteFilterChoices(controller.filterModel) ? (
                <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
                  <FooterKey compact>{t('worktreeJumpPalette.filter.tabKey', 'Tab')}</FooterKey>
                  <span>{t('worktreeJumpPalette.filter.label', 'Filter')}</span>
                </span>
              ) : null}
              {botsEnabled ? (
                <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
                  <FooterKey compact>@</FooterKey>
                  <span>{t('bots.palette.footerBots', 'Bots')}</span>
                </span>
              ) : null}
            </>
          )}
        </div>
      </div>
      <div aria-live="polite" className="sr-only">
        {showLoadingSkeleton ? (
          t('worktreeJumpPalette.loadingResults', 'Loading search results')
        ) : (
          <>
            {scoped
              ? t('bots.palette.scopedStatus', 'Showing only bots. {{count}} results found.', {
                  count: controller.selectableItems.filter((item) => item.type === 'extra').length,
                  defaultValue_one: 'Showing only bots. {{count}} result found.'
                })
              : null}
            {!scoped && controller.filterActive
              ? `${t('worktreeJumpPalette.filter.ariaActiveCount', 'Filter: {{count}} active.', {
                  count: getPaletteFilterSelectionCount(controller.filter),
                  defaultValue_one: 'Filter: {{count}} active.'
                })} `
              : ''}
            {/* The task status row announces the search while results may still come. */}
            {scoped || awaitingTaskResults
              ? null
              : controller.deferredQuery.trim()
                ? t(
                    'auto.components.WorktreeJumpPalette.resultsFound',
                    '{{count}} results found.',
                    {
                      count: resultCount,
                      defaultValue_one: '{{count}} result found.'
                    }
                  )
                : t(
                    'auto.components.WorktreeJumpPalette.itemsAvailable',
                    '{{count}} items available.',
                    {
                      count: resultCount,
                      defaultValue_one: '{{count}} item available.'
                    }
                  )}
            {controller.showCreateAction
              ? ` ${t('auto.components.WorktreeJumpPalette.createActionAvailable', 'Create worktree action available.')}`
              : ''}
          </>
        )}
      </div>
    </>
  )
}
