/**
 * kanban-back-toggle — make the sidebar "Kanban" row a toggle.
 *
 * Core behavior: the row always navigates to /kanban; a re-click while the
 * board is open just re-reveals the page (route unchanged, nothing happens).
 * This plugin intercepts that click (capture phase, before the React bubble
 * handler) and:
 *
 *   - on /kanban  -> navigates back to the last chat route you had open (the
 *                    previous window/tab),
 *   - elsewhere   -> lets the core click through (opens the board as usual);
 *                    any click elsewhere on the app records the chat route
 *                    you are on as "previous".
 *
 * The SDK has NO contribution hook for sidebar nav rows (SidebarNavContribution
 * is path-only; contribution areas are add-only), so this is a DOM
 * post-processing pass in the shared window realm — the same door the
 * clean-model-labels plugin uses. Guards: it only acts on a <button> that
 * contains a nav-row label node ([data-tour^="sidebar-nav-"]) whose text is
 * the Kanban label for your locale; if core changes label/DOM the handler
 * silently stops matching and the row reverts to stock behavior.
 *
 * Install: place this file at
 *   <app machine>/.hermes/desktop-plugins/kanban-back-toggle/plugin.js
 *   (Windows: %USERPROFILE%\.hermes\desktop-plugins\...)
 * The watcher hot-loads it; fallback is Ctrl+K -> "Reload desktop plugins".
 */

import { host, notify } from '@hermes/plugin-sdk'

const BOARD_PATH = '/kanban'

// Label(s) the Kanban nav row can carry, per locale (zh is the app's
// simplified-Chinese bundle). An uncovered locale -> no match -> stock row.
const LABELS = new Set(['kanban', 'かんばん', '看板'])

// Mirror of core's routePathname (strip query/hash, leading slash) over the
// hash router's location.
function currentPathname() {
  const raw = String(window.location.hash || '').replace(/^#/, '')
  const path = raw.split('?')[0].split('#')[0]

  return path.startsWith('/') ? path : '/' + path
}

// The <button> if it is a sidebar nav row whose label reads "Kanban" (case
// is normalized so case-shifted translations still match).
function isKanbanNavRow(button) {
  const labelNode = button.querySelector('[data-tour^="sidebar-nav-"]')

  if (!labelNode) {
    return false
  }

  return LABELS.has(String(labelNode.textContent || '').trim().toLowerCase())
}

export default {
  id: 'kanban-back-toggle',
  name: 'Kanban Back Toggle',
  description: 'Clicking the sidebar Kanban row while the board is open returns you to the chat you were on.',
  register(ctx) {
    let lastChatRoute = null

    const recordIfChat = () => {
      const path = currentPathname()

      // The board and settings overlays are not "the previous window".
      if (path !== BOARD_PATH && !path.startsWith('/settings')) {
        lastChatRoute = path
      }
    }

    // Cold start: adopt whatever route the app restored us onto.
    recordIfChat()

    const onHash = () => recordIfChat()

    // Any bubble click records the route the app just landed on (covers core
    // router updates that beat/skip the hashchange event).
    const onClickTrack = () => recordIfChat()

    // The decisive pass: capture-phase, so the sidebar row's React onClick
    // never runs when we decide to act. Registered AFTER the tracker, so on
    // the board the tracker records /kanban (harmless) before we branch.
    const onToggleClick = event => {
      if (!event || event.defaultPrevented || !event.target || !event.target.closest) {
        return
      }

      const button = event.target.closest('button')

      if (!button || !isKanbanNavRow(button)) {
        return
      }

      // Only act while the BOARD itself is the visible page; from anywhere
      // else the row should just open the board (stock behavior).
      if (currentPathname() !== BOARD_PATH) {
        return
      }

      event.preventDefault()
      event.stopPropagation()

      host.navigate(lastChatRoute || '/')
    }

    window.addEventListener('hashchange', onHash)
    document.addEventListener('click', onClickTrack, true)
    document.addEventListener('click', onToggleClick, true)

    ctx.onDispose(() => {
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('click', onClickTrack, true)
      document.removeEventListener('click', onToggleClick, true)
    })

    notify({ kind: 'info', message: 'Kanban row now toggles back to your last chat.' })
  }
}
