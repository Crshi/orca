import type React from 'react'

export type WorktreeJumpPaletteBodyDelegate = {
  resultsReady: boolean
  isQuerySettled: boolean
  shouldGateAutoEnterOnDomain: () => boolean
  onCommandKeyDown: (event: React.KeyboardEvent) => void
  onCommandKeyDownCapture: (event: React.KeyboardEvent) => void
  onInputValueChange: (value: string) => void
  onInputSyncCursor: (input: HTMLInputElement) => void
  onInputKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => boolean
  openFilterMenu: () => boolean
  leaveBotScope: (restored: string) => void
  revealResultsNow: () => void
  onCommandSelectionChange: (itemId: string) => void
}

export type WorktreeJumpPaletteHostBridge = {
  visible: boolean
  lingering: boolean
  skeletonAlreadyPainted: boolean
  query: string
  setQuery: React.Dispatch<React.SetStateAction<string>>
  scope: 'all' | 'bots'
  setScope: React.Dispatch<React.SetStateAction<'all' | 'bots'>>
  inputRef: React.RefObject<HTMLInputElement | null>
  dialogElement: HTMLElement | null
  setDialogElement: React.Dispatch<React.SetStateAction<HTMLElement | null>>
  trailingSlotEl: HTMLDivElement | null
  setCommandSelectedItemId: (itemId: string) => void
  setBodyDelegate: (delegate: WorktreeJumpPaletteBodyDelegate | null) => void
}
