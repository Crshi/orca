import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store/index'
import { physicalWorkspaceOf } from '../../../../shared/workspace/identity/person-workspace-key'
import { preloadRightSidebarPanel } from './right-sidebar-panel-loaders'

const LazyRightSidebar = lazyWithPreload(() => import('./RightSidebar'), {
  reloadKey: 'right-sidebar'
})

export function preloadSelectedRightSidebarPanel(): void {
  const state = useAppStore.getState()
  const isFolderWorkspace = state.activeWorkspaceKey
    ? physicalWorkspaceOf(state.activeWorkspaceKey).startsWith('folder:')
    : false
  preloadRightSidebarPanel(state.rightSidebarTab, isFolderWorkspace)
}

export const RightSidebar = Object.assign(LazyRightSidebar, {
  preload: (): void => {
    LazyRightSidebar.preload()
    preloadSelectedRightSidebarPanel()
  }
})
