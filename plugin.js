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
 * That case is restored through host.openSession (core's own sidebar-row
 * door: fronts the existing tile in place, never drops it); sessions with no
 * open tab fall back to a route navigation to the last chat route. NEVER
 * route-navigate to a tiled session id - core's resume path then closes the
 * redundant tile ("either main OR a tile"). After an openSession restore the
 * route is re-anchored to the remembered MAIN chat route (never a tile), so
 * the hash truthfully says "chat" and the next row-click re-opens the page
 * instead of toggling onto the chat that is already showing. Any other row click passes through stock (opens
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



export default {
  id: 'nav-back-toggle',
  name: 'Nav Back Toggle',
  description: 'Clicking an open page in the sidebar (Kanban, Capabilities, Messaging, Artifacts, Scheduled jobs, Settings) returns you to the chat tab you were on.',
  register(ctx) {
    let lastChatRoute = null
    let lastFocusedTileId = null

    // "A page pane is the thing on screen." Derived ONLY from transitions we
    // can trust: hashchanges, our own pass-through opens, and our own
    // restores - never re-derived from the (possibly stale) hash on click:
    // the hash can stay on the page route after a restore when the router
    // swallows a same-ish navigate, which is what made the row a dead button
    // in v8. If the flag ever goes stale-true, the worst case is a normal
    // core re-open (navigateToWorkspacePage reveals imperatively).
    let pageFronted = false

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
    pageFronted = knownPages.has(currentPathname())
    recordFocusedTile()

    const onHash = () => {
      recordIfChat()
      pageFronted = knownPages.has(currentPathname())
      deferTile()
    }

    // Any bubble click: record the route the app just landed on and re-read
    // the focused tab after the click's DOM effects. Deliberately does NOT
    // re-derive pageFronted from the hash - the hash is exactly the signal
    // that can be stale after a door restore.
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

      // Toggle only when BOTH the hash says this page AND we positively know
      // a page is fronted. From anywhere else the row just opens its page
      // (stock behavior) - including the stale-hash case, where the pass-
      // through lets core's imperative reveal bring the board back.
      if (currentPathname() !== target) {
        pageFronted = true  // this click is about to front the page
        return
      }

      if (!pageFronted) {
        pageFronted = true
        return  // stale hash on this very target: let core re-open/re-reveal
      }

      event.preventDefault()
      event.stopPropagation()
      pageFronted = false

      // Most recently focused session tab wins, restored through core's OWN
      // open door (host.openSession = the sidebar-row path): if the session
      // is still an open tile it is fronted in place (instant, no route
      // change, tile preserved); otherwise it loads into main. A raw route
      // navigation to a tiled session id would make core drop that tile
      // ("a session is either main OR a tile"), which is exactly the
      // vanished-tab bug this replaces.
      const chatRoute = lastChatRoute || '/'

      // openSession fronts the tile WITHOUT touching the route - the hash
      // would stay on the page. Re-anchor the route to the remembered MAIN
      // chat route (main is never a tile, core's either/or invariant, so it
      // cannot drop anything; a chat route never re-fronts the workspace
      // pane, so the fronted tile stays visible) - and FORCE the hash if the
      // router swallowed the navigate, so the hash is never the reason a
      // later click misjudges what is on screen.
      const anchor = () => {
        host.navigate(chatRoute)

        try {
          setTimeout(() => {
            try {
              if (currentPathname() === target) {
                window.location.hash = `#${chatRoute}`
              }
            } catch {
              /* detached window: nothing to anchor */
            }
          }, 0)
        } catch {
          /* no timers (odd host): accept the possibly stale hash; the
             pageFronted flag still routes re-opens correctly */
        }
      }

      if (lastFocusedTileId && typeof host.openSession === 'function') {
        try {
          const p = host.openSession(lastFocusedTileId)

          if (p && typeof p.catch === 'function') {
            // Door failed (dead profile etc.): fall back to the remembered
            // chat route rather than the tile id (id-routing could drop a tile).
            p.catch(anchor)
          }

          anchor()

          return
        } catch {
          // fall through to the route fallback below
        }
      }

      anchor()
    }

    window.addEventListener('hashchange', onHash)
    document.addEventListener('click', onClickTrack, true)
    document.addEventListener('click', onToggleClick, true)

    ctx.onDispose(() => {
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('click', onClickTrack, true)
      document.removeEventListener('click', onToggleClick, true)
    })

    // Keep-warm: ping this plugin's OWN rig-side backend (/api/plugins/
    // nav-back-toggle/ping), carrying the active profile so the gateway-side
    // thread warms exactly the skills cache the Capabilities page will read.
    // First ping after the backend is installed also TRIGGERS its hot-mount
    // (no dashboard restart needed); the backend then self-sustains every
    // ~22s. Purely additive: 404/401/offline are swallowed and behavior is
    // unchanged. (v5's '/board' warm was a silent no-op: ctx.rest is scoped
    // to this plugin's own namespace, not kanban's.)
    const warm = () => {
      try {
        let profile = ''

        try {
          profile = String(host.state.profile.get() || '')
        } catch {
          /* no profile atom: warm the launch scope */
        }

        // gen/h probe params: the rig-side backend logs (gen, route) on
        // change, which tells the rig which plugin build is installed and
        // what route the user's UI was on when the ping fired.
        const qs = ['gen=v10']

        if (profile) {
          qs.push(`profile=${encodeURIComponent(profile)}`)
        }

        qs.push(`h=${encodeURIComponent(currentPathname() || '')}`)

        const p = ctx.rest(`/ping?${qs.join('&')}`)

        if (p && typeof p.catch === 'function') {
          p.catch(() => {})
        }
      } catch {
        // no REST door / no backend half: stay silent
      }
    }

    warm()
    const warmTimer = setInterval(warm, 60_000)
    ctx.onDispose(() => clearInterval(warmTimer))

    host.notify({ kind: 'info', message: 'Sidebar pages toggle back to your last chat (v10).' })
  }
}
