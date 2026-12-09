import { reactive } from 'vue'
import type { CrTab } from './crStore'

/** Current drag in the lists view (HTML5 drag and drop does not expose its payload during dragover). */
export const dnd = reactive({
  ids: [] as string[],
  from: null as CrTab | null,
  /** Insertion index in the current list (reorder), or null. */
  overIndex: null as number | null,
  /** Sidebar target under the pointer: list id, 'watchlist' or 'favorites'. */
  overTarget: null as string | null,
  /** Shift held: move instead of copy. */
  move: false,
})

export function endDrag() {
  dnd.ids = []
  dnd.from = null
  dnd.overIndex = null
  dnd.overTarget = null
  dnd.move = false
}

/** Small "3 séries" ghost instead of the browser's screenshot of the row. */
export function setDragGhost(event: DragEvent, count: number, title: string) {
  const ghost = document.createElement('div')
  ghost.textContent = count > 1 ? `${count} séries` : title
  Object.assign(ghost.style, {
    position: 'fixed',
    top: '-1000px',
    padding: '6px 12px',
    borderRadius: '999px',
    background: '#ff640a',
    color: '#000',
    font: '600 13px system-ui, sans-serif',
    maxWidth: '260px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  })
  document.body.appendChild(ghost)
  event.dataTransfer?.setDragImage(ghost, 12, 12)
  setTimeout(() => ghost.remove(), 0)
}
