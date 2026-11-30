/**
 * nav-back-toggle — make the sidebar nav rows toggles.
 *
 * Core behavior: a nav row (Capabilities, Messaging, Artifacts, Scheduled
 * jobs, and contributed page rows like Kanban) always navigates TO its page;
 * a re-click while that page is open just re-reveals it (route unchanged,
 * nothing happens). This plugin intercepts that click (capture phase, before
 * the React bubble handler) and:
 *
 *   - the row's page is the open page -> navigates back to the chat route you
 *     last had open (the "previous window"); with no recorded chat it lands
 *     on "/" (new chat), where the sessions sidebar is what you see,
 *   - any other row / anywhere else -> lets the core click through (opens the
 *     page as usual); clicks elsewhere record the chat route you are on.
 *
 * The "New session" row is deliberately untouched — it is an action, not a
 * page.
 *
 * The SDK has NO contribution hook for sidebar nav rows (SidebarNavContribution
 * is path-only; contribution areas are add-only), so this is a DOM
 * post-processing pass in the shared window realm — the same door the
 * clean-model-labels plugin uses. Guards: it only acts on a <button>
 * containing a nav-row label node ([data-tour^="sidebar-nav-"]); the row's
 * target page is the built-in route for known ids, else "/" + the row id
 * (which is exactly how page plugins name their nav rows, e.g. kanban's
 * "nav" row at /kanban). The toggle fires ONLY when that target equals the
 * current page, so an unrecognized row/route convention degrades to stock
 * behavior, never to a wrong navigation.
 *
 * Install: place this file at
 *   <app machine>/.hermes/desktop-plugins/nav-back-toggle/plugin.js
 *   (Windows: %USERPROFILE%\.hermes\desktop-plugins\nav-back-toggle\plugin.js)
 * The watcher hot-loads it; fallback is Ctrl+K -> "Reload desktop plugins".
 */

import { host } from '@hermes/plugin-sdk'

// Core sidebar nav rows with stable ids (src/app/chat/sidebar/index.tsx).
const BUILTIN_ROUTES = {
  capabilities: '/capabilities',
  messaging: '/messaging',
  artifacts: '/artifacts',
  cron: '/cron',
  agents: '/agents'
}

// Contributed page rows that deviate from the "/" + id convention (observed
// in-repo). Unknown conventions degrade to stock behavior, never a wrong nav.
const CONTRIBUTED_ROUTES = {
  nav: '/kanban' // the kanban plugin's row: { id: 'nav', path: '/kanban' }
}

// Every full-page/overlay route that is never "the previous chat window"
// (src/app/routes.ts APP_ROUTES minus the chat routes).
const PAGE_PATHS = new Set([
  '/settings',
  '/command-center',
  '/session-import',
  '/capabilities',
  '/messaging',
  '/webhooks',
  '/artifacts',
  '/cron',
  '/profiles',
  '/agents',
  '/starmap'
])

// Mirror of core's routePathname (strip query/hash, leading slash) over the
// hash router's location.
function currentPathname() {
  const raw = String(window.location.hash || '').replace(/^#/, '')
  const path = raw.split('?')[0].split('#')[0]

  return path.startsWith('/') ? path : '/' + path
}

// If the <button> is a sidebar nav row, its row id; else null.
function navRowId(button) {
  const labelNode = button.querySelector('[data-tour^="sidebar-nav-"]')

  if (!labelNode) {
    return null
  }

  return String(labelNode.getAttribute('data-tour') || '').replace(/^sidebar-nav-/, '') || null
}

// The page a nav row opens, or null when we do not know / it is an action
// row. Contributed page rows follow the "/" + id convention (kanban plugin's
// row id is literally "nav" at path "/kanban").
function rowTargetPath(id) {
  if (!id || id === 'new-session') {
    return null
  }

  if (BUILTIN_ROUTES[id]) {
    return BUILTIN_ROUTES[id]
  }

  if (CONTRIBUTED_ROUTES[id]) {
    return CONTRIBUTED_ROUTES[id]
  }

  return '/' + id
}

export default {
  id: 'nav-back-toggle',
  name: 'Nav Back Toggle',
  description: 'Clicking an open page in the sidebar (Kanban, Capabilities, Messaging, Artifacts, Scheduled jobs) returns you to your last chat tab.',
  register(ctx) {
    let lastChatRoute = null

    // Pages we treat as "not a chat window": all core routes, the flagship
    // contributed page, plus every page a rendered nav row points at
    // (contributed rows follow the "/" + id convention; the DOM is scanned at
    // record time, so a page plugin installed later is picked up live).
    const knownPages = new Set(PAGE_PATHS)

    const refreshKnownPages = () => {
      for (const node of document.querySelectorAll('[data-tour^="sidebar-nav-"]')) {
        const target = rowTargetPath(String(node.getAttribute('data-tour') || '').replace(/^sidebar-nav-/, ''))

        if (target) {
          knownPages.add(target)
        }
      }
    }

    const recordIfChat = () => {
      refreshKnownPages()

      const path = currentPathname()

      if (!knownPages.has(path)) {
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
    // never runs when we decide to act. Registered AFTER the tracker.
    const onToggleClick = event => {
      if (!event || event.defaultPrevented || !event.target || !event.target.closest) {
        return
      }

      const button = event.target.closest('button')

      if (!button) {
        return
      }

      const target = rowTargetPath(navRowId(button))

      if (!target) {
        return
      }

      // Toggle only when this row's own page is the page on screen; from
      // anywhere else the row should just open its page (stock behavior).
      if (currentPathname() !== target) {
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

    host.notify({ kind: 'info', message: 'Sidebar pages now toggle back to your last chat.' })
  }
}
