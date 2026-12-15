import { memo, Suspense, useEffect, useRef, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { RightSidebar } from '@/components/right-sidebar/right-sidebar-preload'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import { useTranslate } from '@/i18n/use-translate'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { useBotShareReceiveRequest } from '@/components/bots/sharing/bot-share-receive-open'
import { useHandToBotRequest } from '@/components/bots/hand-to-bot/hand-to-bot-open'
import { SlackSetupMount } from '@/components/bots/slack/SlackSetupMount'
import { DiscordSetupMount } from '@/components/bots/discord/DiscordSetupMount'
import { TelegramSetupMount } from '@/components/bots/telegram/TelegramSetupMount'
import { SharedBotPendingPage } from '@/components/bots/SharedBotPendingPage'
import {
  clampRightSidebarPanelWidth,
  computeMaxRightSidebarPanelWidth,
  RIGHT_SIDEBAR_MIN_WIDTH,
  selectRightSidebarActivityBarWidth
} from '@/components/right-sidebar/layout/right-sidebar-width'
import { RightSidebarPanelCard } from '@/components/right-sidebar/layout/right-sidebar-panel-card'
import {
  RightSidebarResizeHandle,
  useWidthReadout
} from '@/components/right-sidebar/layout/right-sidebar-resize-handle'
import {
  getRightSidebarTabLabel,
  RightSidebarPanelLoadingState
} from '@/components/right-sidebar/RightSidebarPanelLoadingState'
import type { AppChromeLayout } from './chrome/use-app-chrome-layout'

const HandToBotFlow = lazy(() =>
  import('../components/bots/hand-to-bot/HandToBotFlow').then((module) => ({
    default: module.HandToBotFlow
  }))
)
const BotTemplatesDialog = lazy(() => import('../components/bots/templates/BotTemplatesDialog'))
const BotShareReceiveFlow = lazy(() =>
  import('../components/bots/sharing/BotShareReceiveFlow').then((module) => ({
    default: module.BotShareReceiveFlow
  }))
)
const GitHubInstallMount = lazy(() =>
  import('../components/bots/github/GitHubInstallMount').then((module) => ({
    default: module.GitHubInstallMount
  }))
)

function BotShareReceiveMount(): React.JSX.Element | null {
  const request = useBotShareReceiveRequest()
  return request ? (
    <Suspense fallback={null}>
      <BotShareReceiveFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

function BotTemplatesMount(): React.JSX.Element | null {
  const open = useAppStoreKey('activeModal', (activeModal) => activeModal === 'bot-templates')
  return open ? (
    <Suspense fallback={null}>
      <BotTemplatesDialog />
    </Suspense>
  ) : null
}

function HandToBotMount(): React.JSX.Element | null {
  const request = useHandToBotRequest()
  return request ? (
    <Suspense fallback={null}>
      <HandToBotFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

/** Share the exact eager pending page and loading cue with fixtures so cold shared-bot opens never cover the page with a blank layer. */
export function SharedBotPendingPageHost(): React.JSX.Element | null {
  return <SharedBotPendingPage />
}

/**
 * Eager lightweight right-sidebar chrome shown while the full RightSidebar chunk resolves:
 * keeps header drag region, close button, resize handle, and panel-specific loading state interactive.
 */
export function RightSidebarLoadingFallback({
  layout,
  onResizingChange
}: {
  layout: Pick<AppChromeLayout, 'appRailWidth' | 'showSidebar' | 'sidebarOpen' | 'sidebarWidth'>
  onResizingChange?: (resizing: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const savedWidth = useAppStoreKey('rightSidebarWidth')
  const rightSidebarTab = useAppStoreKey('rightSidebarTab')
  const activityBarPosition = useAppStoreKey('activityBarPosition')
  const setRightSidebarWidth = appStoreActions.setRightSidebarWidth
  const toggleRightSidebar = appStoreActions.toggleRightSidebar
  const activityBarWidth = selectRightSidebarActivityBarWidth({ activityBarPosition })
  const leftColumnWidth =
    layout.appRailWidth + (layout.showSidebar && layout.sidebarOpen ? layout.sidebarWidth : 0)
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : null
  const reservedWidth = activityBarWidth + leftColumnWidth
  const maxWidth = computeMaxRightSidebarPanelWidth(viewportWidth, reservedWidth)
  const panelWidth = clampRightSidebarPanelWidth(savedWidth, viewportWidth, reservedWidth)
  const resizeHandleRef = useRef<HTMLDivElement | null>(null)
  const announceDraftWidth = useWidthReadout(resizeHandleRef)
  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLDivElement>({
    isOpen: true,
    width: panelWidth,
    minWidth: RIGHT_SIDEBAR_MIN_WIDTH,
    maxWidth,
    deltaSign: -1,
    renderedExtraWidth: activityBarWidth,
    setWidth: setRightSidebarWidth,
    onDraftWidthChange: announceDraftWidth
  })
  useEffect(() => {
    onResizingChange?.(isResizing)
  }, [isResizing, onResizingChange])
  useEffect(() => () => onResizingChange?.(false), [onResizingChange])
  const tabTitle = getRightSidebarTabLabel(rightSidebarTab, t)

  const closeButton = (
    <button
      type="button"
      className="sidebar-toggle mr-1"
      onClick={toggleRightSidebar}
      {...keepPaneFocusPressProps}
      aria-label={t('auto.components.right.sidebar.index.e8e2e4ce74', 'Toggle right sidebar')}
    >
      <SidebarToggleIcon side="right" size={16} />
    </button>
  )

  return (
    <div
      ref={containerRef}
      data-right-sidebar-open=""
      className="relative flex-shrink-0 flex flex-row overflow-visible"
    >
      <div
        data-right-sidebar-panel-column=""
        className="flex flex-col flex-1 min-w-0 bg-app-canvas overflow-hidden"
      >
        {activityBarPosition === 'top' ? (
          <div className="flex h-(--app-header-height) min-h-(--app-header-height) items-center justify-between border-b border-sidebar-border px-3 right-sidebar-header-drag">
            <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
              {tabTitle}
            </span>
            <div className="flex items-center [-webkit-app-region:no-drag]">{closeButton}</div>
          </div>
        ) : (
          <div className="flex h-(--app-header-height) min-h-(--app-header-height) items-center justify-between border-b border-sidebar-border px-3 right-sidebar-header-side-inset right-sidebar-header-drag">
            <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
              {tabTitle}
            </span>
            <div className="flex items-center [-webkit-app-region:no-drag]">{closeButton}</div>
          </div>
        )}
        <RightSidebarPanelCard activityBarPosition={activityBarPosition}>
          <RightSidebarPanelLoadingState tab={rightSidebarTab} />
        </RightSidebarPanelCard>
      </div>
      <RightSidebarResizeHandle
        handleRef={resizeHandleRef}
        isResizing={isResizing}
        width={panelWidth}
        maxWidth={maxWidth}
        onResizeStart={onResizeStart}
        onWidthChange={setRightSidebarWidth}
      />
      {activityBarPosition === 'side' ? (
        <div className="flex flex-col items-center w-10 min-w-[40px] bg-app-canvas side-activity-bar-windows-inset" />
      ) : null}
    </div>
  )
}

/** Keeps an active loading-fallback resize gesture alive until mouseup before mounting the resolved RightSidebar. */
export function RightSidebarLazyHost({
  layout,
  children
}: {
  layout: Pick<
    AppChromeLayout,
    'appRailWidth' | 'showSidebar' | 'sidebarOpen' | 'sidebarWidth' | 'rightSidebarOpen'
  >
  children: React.ReactNode
}): React.JSX.Element | null {
  const [chunkReady, setChunkReady] = useState(() =>
    typeof RightSidebar.isLoaded === 'function' ? RightSidebar.isLoaded() : true
  )
  const [isFallbackResizing, setIsFallbackResizing] = useState(false)

  useEffect(() => {
    if (chunkReady || typeof RightSidebar.load !== 'function') {
      return
    }
    let active = true
    void RightSidebar.load().then(
      () => {
        if (active) {
          setChunkReady(true)
        }
      },
      () => {
        if (active) {
          setChunkReady(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [chunkReady])

  if (!chunkReady || isFallbackResizing) {
    return layout.rightSidebarOpen ? (
      <RightSidebarLoadingFallback layout={layout} onResizingChange={setIsFallbackResizing} />
    ) : null
  }

  return (
    <Suspense
      fallback={layout.rightSidebarOpen ? <RightSidebarLoadingFallback layout={layout} /> : null}
    >
      {children}
    </Suspense>
  )
}

// Requests arrive through each dialog's own subscription, independently of page layout.
export const BotDialogMounts = memo(function BotDialogMounts(): React.JSX.Element {
  return (
    <>
      <BotShareReceiveMount />
      <BotTemplatesMount />
      <HandToBotMount />
      <SlackSetupMount />
      <DiscordSetupMount />
      <TelegramSetupMount />
      <Suspense fallback={null}>
        <GitHubInstallMount />
      </Suspense>
    </>
  )
})
