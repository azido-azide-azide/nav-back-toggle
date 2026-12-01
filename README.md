# nav-back-toggle

A Hermes Agent **desktop UI plugin**: turns the sidebar **page rows** into
toggles. Clicking the row of the page that is already open — Kanban,
Capabilities, Messaging, Artifacts, Scheduled jobs, or any contributed page —
takes you back to the chat tab you were on (the "previous window"). Clicking
any row from anywhere else opens its page as usual. The **New session** row is
deliberately untouched: it is an action, not a page.

## Why a DOM pass?

The plugin SDK contributes sidebar nav rows as a bare path — core always
navigates *to* the route, so a re-click while already on the page does
nothing, and there is no official hook to override the row's click. This
plugin intercepts the click in the capture phase (before core's React
handler). "The chat you were on" is resolved as the FOCUSED session tab
(`[data-tree-tab^="session-tile:"][aria-selected="true"]` — tab focus never
touches the route hash, which is why route-only tracking returned you to the
wrong session). It is restored through `host.openSession` — the SDK's twin of
core's own sidebar-row door: an already-open tile is fronted in place (no
route change, no remount, the tile SURVIVES), and only a session with no open
tab loads into main via the remembered chat route. Route-navigating a tiled
session id directly is what used to make core drop that tile ("a session is
either the main thread OR a tile — never both"), the vanished-tab bug v7
fixes. Rows are matched two ways: core's durable `data-tour="sidebar-nav-*"`
nav-row handles, falling back to the row's localized label text (en/de/fr/ja/zh)
on builds without handles. A row's target page is resolved from a built-in
route map plus the `/ + id` convention page plugins use (with the kanban
plugin's known `nav -> /kanban` deviation). The Kanban statusbar count pill
toggles the same way. The toggle fires **only** when the row's own page is the
page on screen — so an unrecognized label, id, or DOM change makes the plugin a
silent no-op and the row reverts to stock behavior. It can never mis-navigate
on a guess.

## Install (no build step)

Either:

- **In-app:** Settings (or Capabilities) → Plugins → **Install from Git** →
  paste this repo URL. The repo must stay **public** for the credential-less
  installer.
- **Manually:** place `plugin.js` at
  `<hermes home>/desktop-plugins/nav-back-toggle/plugin.js`
  (Windows: `%USERPROFILE%\.hermes\desktop-plugins\nav-back-toggle\plugin.js`).
  The app watches that folder and hot-loads it; fallback: `Ctrl+K` →
  **Reload desktop plugins**.

A toast — *"Sidebar pages now toggle back to your last chat."* — confirms it
armed. Uninstall: delete the folder (or Uninstall on the Plugins page).

> Upgrade note: if you installed the earlier `kanban-back-toggle`, delete that
> folder — it covers a strict subset of this plugin's behavior.

## Keep-warm (v5)

While enabled, the plugin pings the kanban backend's `/board` endpoint once a
minute through the plugin REST door. That keeps the gateway-side kanban
plugin imported, the auth session fresh, and (for remote connections) the
HTTP/tailnet session warm, so the first board open of a session doesn't pay
cold-start costs. It is purely additive: if the kanban plugin is disabled or
the gateway is unreachable, every failure is swallowed and behavior is
unchanged.

## Tested

11 jsdom tests (router-faithful mocks + a hostile router that swallows navigates: reopen must still pass through and the hash must self-heal) (openSession-door restore with zero route nav, rejection/older-SDK fallbacks, keep-warm call; tab strip stripped mid-test to mirror the app hiding tabs while a page is open): (focused-tab click-back with zero route navigation, tab-closed fallback, label-text fallback rows, no-loop guard, statusbar pill): each page row toggles back on its own page; rows for other
pages and all off-page clicks pass through untouched; New session never
intercepted; unknown contributed rows behave safely both when their page is
open and closed; board→chat→board round trips; overlay routes (Settings,
Command Center) never overwrite the remembered chat; and a static guard checks
every `import { … } from '@hermes/plugin-sdk'` name against the SDK barrel's
real runtime exports.

## rig-backend/ (NOT installed by Install from Git)

`rig-backend/` is provenance for the **gateway-side** half that must be placed
by hand on the rig that serves the dashboard:

    <hermes home>/plugins/nav-back-toggle/dashboard/{manifest.json,plugin_api.py}

plus adding `nav-back-toggle` to `plugins.enabled` in the config that the
dashboard process launches with (and the requesting profile's config, per
plugin-APi scoping). On the dashboard host this keeps the skills-catalog cache
warm for the active profile; the desktop plugin's first `/ping` hot-mounts it
into a running dashboard (no restart). If the folder is absent, the desktop
plugin is inert as before — the keep-warm ping just 404s silently.
