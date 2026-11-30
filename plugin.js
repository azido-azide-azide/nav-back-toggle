/**
 * nav-back-toggle — make the sidebar nav rows (and the Kanban statusbar pill)
 * toggles.
 *
 * Core behavior: a nav row (Kanban, Capabilities, Messaging, Artifacts,
 * Scheduled jobs, Settings, and contributed page rows) always navigates TO
 * its page; a re-click while that page is open just re-reveals it (route
 * unchanged, nothing happens). This plugin intercepts that click (capture
 * phase, before the React bubble handler) and navigates back to the chat you
 * were on — the FOCUSED session tab when one exists (data-tree-tab=
 * "session-tile:<id>" with aria-selected, which never touches the route).
 * That case re-activates by CLICKING the still-mounted tab (instant, no
 * remount); only sessions with no open tab take a route navigation to the
 * last chat route. Any other row click passes through stock (opens
 * its page); clicks elsewhere record where you were.
 *
 * The "New session" row is deliberately untouched — it is an action, not a
 * page. The Kanban statusbar pill toggles the same way while the board is up.
 *
 * The SDK has NO contribution hook for sidebar nav rows (SidebarNavContribution
 * is path-only; contribution areas are add-only), so this is a DOM
 * post-processing pass in the shared window realm — the same door the
 * clean-model-labels plugin uses. Row matching is dual: the durable
 * [data-tour="sidebar-nav-<id>"] handle (core since 2026-08) OR the row's
 * localized label text; the toggle fires ONLY when the matched row's target
 * page equals the current route, so an unrecognized convention degrades to
 * stock behavior, never to a wrong navigation.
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
  agents: '/agents',
  settings: '/settings'
}

// Contributed page rows that deviate from the "/" + id convention (observed
// in-repo). Unknown conventions degrade to stock behavior, never a wrong nav.
const CONTRIBUTED_ROUTES = {
  nav: '/kanban' // the kanban plugin's row: { id: 'nav', path: '/kanban' }
}

// Localized sidebar labels -> the row id core gives that nav item (src/i18n
// sidebar.nav tables + the kanban plugin's i18n nav label). Label matching is
// the fallback when a build carries no data-tour handle.
const LABELS = {
  kanban: 'nav',
  かんばん: 'nav',
  看板: 'nav',
  capabilities: 'capabilities',
  fähigkeiten: 'capabilities',
  capacités: 'capabilities',
  スキルとツール: 'capabilities',
  技能与工具: 'capabilities',
  messaging: 'messaging',
  メッセージング: 'messaging',
  消息平台: 'messaging',
  artifacts: 'artifacts',
  artefakte: 'artifacts',
  artefacts: 'artifacts',
  アーティファクト: 'artifacts',
  产物: 'artifacts',
  scheduledjobs: 'cron',
  geplantejobs: 'cron',
  tâchesplanifiées: 'cron',
  スケジュール済みジョブ: 'cron',
  定时任务: 'cron',
  settings: 'settings',
  einstellungen: 'settings',
  paramètres: 'settings'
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

function normalize(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u00A0-]+/g, '')
}

function tourRowId(labelNode) {
  const id = String(labelNode.getAttribute('data-tour') || '').replace(/^sidebar-nav-/, '')

  if (!id) {
    return null
  }

  // Tolerate a namespaced contribution id (`plugin:row` -> `row`).
  const seg = id.split(':')

  return seg[seg.length - 1] || null
}

// If the <button> is a sidebar nav row, its row id; else null.
function navRowId(button) {
  const labelNode = button.querySelector('[data-tour^="sidebar-nav-"]')

  if (labelNode) {
    const id = tourRowId(labelNode)

    if (id) {
      return id
    }
  }

  // No handle in this build: identify built-in rows by their label text.
  const text = normalize((labelNode || button).textContent)

  return LABELS[text] || null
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

// The kanban plugin's statusbar pill (KanbanCount): a <button> with the
// `tabular-nums` count styling, a codicon glyph (<i class="codicon-*">) and a
// digits-only <span>. No label node, no text besides the number.
function isKanbanPill(button) {
  if (button.querySelector('[data-tour]') || button.querySelector('span[data-tip-arrow-only]')) {
    return false
  }

  const spans = button.querySelectorAll('span')
  const icon = button.querySelectorAll('svg').length + button.querySelectorAll('i[class*="codicon-"]').length

  return (
    /\btabular-nums\b/.test(String(button.className || '')) &&
    icon === 1 &&
    spans.length === 1 &&
    /^\d+$/.test(String(spans[0].textContent || '').trim())
  )
}

// The FOCUSED session tab's stored id, if any tab strip marks one active.
// Tab focus never touches the hash, so this is the only DOM-visible signal of
// "the chat I was actually looking at".
function focusedTileId() {
  for (const tab of document.querySelectorAll('[data-tree-tab^="session-tile:"][aria-selected="true"]')) {
    const id = String(tab.getAttribute('data-tree-tab') || '').replace(/^session-tile:/, '')

    if (id) {
      return id
    }
  }

  return null
}

// The tab element hosting a stored session (activated or not), or null.
function tileTabElement(storedId) {
  for (const tab of document.querySelectorAll('[data-tree-tab^="session-tile:"]')) {
    if (String(tab.getAttribute('data-tree-tab') || '').replace(/^session-tile:/, '') === storedId) {
      return tab
    }
  }

  return null
}

// Faithful mouse gesture (pointer+mouse, bubbling, main button) so core's own
// handlers (activateTab: front the mounted pane - no remount, no route load)
// run exactly as on a real click.
function clickElement(el) {
  const Base = typeof window.PointerEvent === 'function' ? window.PointerEvent : window.MouseEvent
  const opts = { bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1 }

  el.dispatchEvent(new Base('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }))
  el.dispatchEvent(new window.MouseEvent('mousedown', opts))
  el.dispatchEvent(new Base('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 0 }))
  el.dispatchEvent(new window.MouseEvent('mouseup', { ...opts, buttons: 0 }))
  el.dispatchEvent(new window.MouseEvent('click', opts))
}

export default {
  id: 'nav-back-toggle',
  name: 'Nav Back Toggle',
  description: 'Clicking an open page in the sidebar (Kanban, Capabilities, Messaging, Artifacts, Scheduled jobs, Settings) returns you to the chat tab you were on.',
  register(ctx) {
    let lastChatRoute = null
    let lastFocusedTileId = null

    // Pages we treat as "not a chat window": all core routes, plus every page
    // a rendered nav row points at (contributed rows follow the "/" + id
    // convention; the DOM is scanned at record time, so a page plugin
    // installed later is picked up live).
    const knownPages = new Set(PAGE_PATHS)

    const refreshKnownPages = () => {
      for (const node of document.querySelectorAll('[data-tour^="sidebar-nav-"]')) {
        const target = rowTargetPath(tourRowId(node))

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

    // Read the tab strip AFTER the current event settles (deferred), so a
    // just-clicked sidebar row / tab has activated its tile by the time we
    // look at aria-selected.
    const recordFocusedTile = () => {
      const id = focusedTileId()

      if (id) {
        lastFocusedTileId = id
      }
    }

    const deferTile = () => {
      try {
        queueMicrotask(recordFocusedTile)
      } catch {
        recordFocusedTile()
      }
    }

    // Cold start: adopt the restored route and, if a tile is already focused,
    // that tab.
    recordIfChat()
    recordFocusedTile()

    const onHash = () => {
      recordIfChat()
      deferTile()
    }

    // Any bubble click: record the route the app just landed on (covers core
    // router updates that beat/skip the hashchange event) and re-read the
    // focused tab after the click's DOM effects.
    const onClickTrack = () => {
      recordIfChat()
      deferTile()
    }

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

      let target = rowTargetPath(navRowId(button))

      if (!target && isKanbanPill(button)) {
        target = '/kanban'
      }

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

      // Most recently focused tab wins. If its pane is still mounted (the
      // usual case), click its tab instead of navigating: core fronts the
      // live pane with zero remount / rehydration - the same fast gesture a
      // manual tab click is. Only a session with no open tab takes the route.
      if (lastFocusedTileId) {
        const tab = tileTabElement(lastFocusedTileId)

        if (tab) {
          clickElement(tab)

          return
        }

        host.navigate('/' + encodeURIComponent(lastFocusedTileId))

        return
      }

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

    // Keep-warm: periodically touch the kanban board endpoint through the
    // plugin REST door so the gateway-side kanban backend stays imported,
    // the auth session stays fresh, and (on remote connections) the
    // tailnet/HTTP session stays warm. Purely additive: every failure is
    // swallowed — when the kanban plugin is disabled or the gateway is
    // unreachable, this is a silent no-op and behavior is unchanged.
    const warm = () => {
      try {
        const p = ctx.rest('/board')

        if (p && typeof p.catch === 'function') {
          p.catch(() => {})
        }
      } catch {
        // no kanban backend / no REST door: stay silent
      }
    }

    warm()
    const warmTimer = setInterval(warm, 60_000)
    ctx.onDispose(() => clearInterval(warmTimer))

    host.notify({ kind: 'info', message: 'Sidebar pages now toggle back to your last chat.' })
  }
}
