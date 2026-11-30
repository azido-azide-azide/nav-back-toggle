# kanban-back-toggle

A Hermes Agent **desktop UI plugin**: turns the sidebar **Kanban** row into a
toggle. Clicking it while the board is open takes you back to the chat tab you
were on (the "previous window"); clicking it from anywhere else opens the
board as usual.

## Why a DOM pass?

The plugin SDK contributes sidebar nav rows as a bare path — core always
navigates *to* the route, so a re-click while already on `/kanban` does
nothing, and there is no official hook to override the row's click. This
plugin intercepts the click in the capture phase (before core's React
handler), only on the button carrying core's `data-tour="sidebar-nav-*"` nav
label whose text is the Kanban label for the active locale. If a future
version changes the label or DOM, the guard stops matching and the row reverts
to stock behavior — the plugin degrades to a silent no-op, never breaks.

## Install (no build step)

The plugin is a single plain-ESM `plugin.js`. Either:

- **In-app:** Settings (or Capabilities) → Plugins → **Install from Git** →
  paste this repo URL. The repo must stay **public** for the credential-less
  installer.
- **Manually:** place `plugin.js` at
  `<hermes home>/desktop-plugins/kanban-back-toggle/plugin.js`
  (Windows: `%USERPROFILE%\.hermes\desktop-plugins\kanban-back-toggle\plugin.js`).
  The app watches that folder and hot-loads it; fallback: `Ctrl+K` →
  **Reload desktop plugins**.

A toast — *"Kanban row now toggles back to your last chat."* — confirms it
armed. Uninstall: delete the folder (or Uninstall on the Plugins page).

## Tested

Logic verified under jsdom: board → returns to last chat route; off-board →
click passes through untouched; board→chat→board round trip; other nav rows
never matched; Settings overlay does not trigger the toggle.
