import type { editor, ISelection } from 'monaco-editor'
import type {
  PanZoomSize,
  PanZoomView
} from '../../../../../../shared/document-preview/pan-zoom-view'

// Sixty-four closed-view entries preserve scroll/cursor/selection/fold state across sessions; open views are pinned and never evicted.
const CACHE_MAX_ENTRIES = 64

type PinnedCacheEntry = {
  map: object
  key: unknown
  evictOverflow: () => void
}

const pinnedKeyOwnersByMap = new WeakMap<object, Map<unknown, Set<string>>>()
const pinnedEntriesByOwner = new Map<string, PinnedCacheEntry[]>()
const liveOwnerChecks = new Set<(ownerId: string) => boolean>()

/** Registers a live open-tab verifier so transient/synthetic IDs stay in bounded LRU and never pin forever. */
export function registerLiveEditorViewStateOwnerCheck(
  check: (ownerId: string) => boolean
): () => void {
  liveOwnerChecks.add(check)
  return () => {
    liveOwnerChecks.delete(check)
  }
}

function isVerifiedLiveOwner(ownerId: string): boolean {
  if (liveOwnerChecks.size === 0) {
    return true
  }
  for (const check of liveOwnerChecks) {
    if (check(ownerId)) {
      return true
    }
  }
  return false
}

function isKeyPinned(map: object, key: unknown): boolean {
  const owners = pinnedKeyOwnersByMap.get(map)?.get(key)
  return owners !== undefined && owners.size > 0
}

function evictOverflowUnpinned<K, V>(map: Map<K, V>, maxEntries: number): void {
  const pinnedMap = pinnedKeyOwnersByMap.get(map)
  let pinnedInMap = 0
  if (pinnedMap && pinnedMap.size > 0) {
    for (const candidate of map.keys()) {
      const owners = pinnedMap.get(candidate)
      if (owners && owners.size > 0) {
        pinnedInMap += 1
      }
    }
  }
  let excess = map.size - pinnedInMap - maxEntries
  if (excess <= 0) {
    return
  }
  for (const candidate of map.keys()) {
    if (excess <= 0) {
      break
    }
    if (!isKeyPinned(map, candidate)) {
      map.delete(candidate)
      excess -= 1
    }
  }
}

function pinCacheKey<K, V>(map: Map<K, V>, key: K, ownerId: string, maxEntries: number): void {
  let byKey = pinnedKeyOwnersByMap.get(map)
  if (!byKey) {
    byKey = new Map()
    pinnedKeyOwnersByMap.set(map, byKey)
  }
  let owners = byKey.get(key)
  if (!owners) {
    owners = new Set()
    byKey.set(key, owners)
  }
  if (!owners.has(ownerId)) {
    owners.add(ownerId)
    let entries = pinnedEntriesByOwner.get(ownerId)
    if (!entries) {
      entries = []
      pinnedEntriesByOwner.set(ownerId, entries)
    }
    entries.push({ map, key, evictOverflow: () => evictOverflowUnpinned(map, maxEntries) })
  }
}

/** Release open-view pins when a tab actually closes so its snapshots return to bounded LRU eviction. */
export function unpinEditorViewStateOwner(ownerId: string): void {
  const entries = pinnedEntriesByOwner.get(ownerId)
  if (!entries) {
    return
  }
  pinnedEntriesByOwner.delete(ownerId)
  const evictByMap = new Map<object, () => void>()
  for (const entry of entries) {
    const byKey = pinnedKeyOwnersByMap.get(entry.map)
    const owners = byKey?.get(entry.key)
    if (owners) {
      owners.delete(ownerId)
      if (owners.size === 0) {
        byKey?.delete(entry.key)
      }
    }
    evictByMap.set(entry.map, entry.evictOverflow)
  }
  for (const evictOverflow of evictByMap.values()) {
    evictOverflow()
  }
}

/** Bound module-scoped maps with insertion-order LRU while keeping still-open views pinned until close. */
export function setWithLRU<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number = CACHE_MAX_ENTRIES,
  ownerId?: string
): void {
  map.delete(key)
  map.set(key, value)
  if (ownerId && isVerifiedLiveOwner(ownerId)) {
    pinCacheKey(map, key, ownerId, maxEntries)
  }
  if (map.size > maxEntries) {
    evictOverflowUnpinned(map, maxEntries)
  }
}

// Module maps preserve positions across remount without broadcasting store updates on every scroll.
export const scrollTopCache = new Map<string, number>()

// Keep cursor/selection changes outside Zustand for the same no-rerender reason.
export const editorSelectionCache = new Map<string, readonly ISelection[]>()

// Store pdf.js user-space locations; pixel offsets drift when pane width/zoom rebuilds page layout.
export type PdfViewPosition = { pageNumber: number; top: number; left: number }
export const pdfViewPositionCache = new Map<string, PdfViewPosition>()

// Persist per-clip position and speed across media-tab unmounts so return does not restart the clip.
export const mediaPlaybackStateCache = new Map<
  string,
  { currentTime: number; playbackRate: number }
>()

// One volume/mute choice shared by every media preview so new previews open at the user's last level.
export const mediaVolumePreference = { volume: 1, muted: false }

// Monaco diff view state includes both cursors/selections and model state; preserve that context beyond numeric scrolling, as VS Code does.
export const diffViewStateCache = new Map<string, editor.IDiffEditorViewState>()

// Full Monaco view state carries folds and horizontal scroll that scrollTop/selection caches miss.
export const editorViewStateCache = new Map<string, editor.ICodeEditorViewState>()

// Preserve per-pane image pan/zoom transforms across parking remounts until the tab closes.
export type ImagePanZoomSnapshot = { content: PanZoomSize; view: PanZoomView }
export const imagePanZoomCache = new Map<string, ImagePanZoomSnapshot>()
