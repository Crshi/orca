import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome/ui-chrome-types'

export const rightSidebarPanelLoaders = {
  explorer: () => import('./file-explorer/panel/FileExplorer'),
  folderSourceControl: () => import('./folder-workspaces/FolderWorkspaceSourceControlPanel'),
  sourceControl: () => import('./source-control/panel/SourceControl'),
  checks: () => import('./checks-panel/ChecksPanel'),
  ports: () => import('./ports/PortsPanel'),
  vault: () => import('./ai-vault/panel/AiVaultSidebarPanel'),
  workspaces: () => import('./folder-workspaces/FolderWorkspaceWorktreesPanel'),
  prChecks: () => import('./hosted-review/folder-checks/FolderWorkspacePrChecksPanel'),
  botActivity: () => import('../bots/BotActivityPanel'),
  botConnectors: () => import('../bots/BotConnectorsPanel'),
  botChats: () => import('../bots/BotChatsPanel'),
  botPeople: () => import('../bots/people/BotPeoplePanel')
} as const

/** Start loading the active panel chunk in parallel with the right sidebar shell to avoid a 2-stage waterfall. */
export function preloadRightSidebarPanel(
  tab: ActiveRightSidebarTab,
  isFolderWorkspace: boolean
): void {
  switch (tab) {
    case 'explorer':
      void rightSidebarPanelLoaders.explorer()
      break
    case 'source-control':
      void (isFolderWorkspace
        ? rightSidebarPanelLoaders.folderSourceControl()
        : rightSidebarPanelLoaders.sourceControl())
      break
    case 'checks':
      void rightSidebarPanelLoaders.checks()
      break
    case 'ports':
      void rightSidebarPanelLoaders.ports()
      break
    case 'vault':
      void rightSidebarPanelLoaders.vault()
      break
    case 'workspaces':
      void rightSidebarPanelLoaders.workspaces()
      break
    case 'pr-checks':
      void rightSidebarPanelLoaders.prChecks()
      break
    case 'bot-activity':
      void rightSidebarPanelLoaders.botActivity()
      break
    case 'bot-connectors':
      void rightSidebarPanelLoaders.botConnectors()
      break
    case 'bot-chats':
      void rightSidebarPanelLoaders.botChats()
      break
    case 'bot-people':
      void rightSidebarPanelLoaders.botPeople()
      break
    case 'bot-automations':
    default:
      break
  }
}
