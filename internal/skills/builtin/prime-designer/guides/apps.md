# Build around a repeated task

Write the workflow as object → action → visible outcome. Example: select a recording → trim the end → play the shortened clip. Give the waveform the space, put handles on it and show the new duration beside playback. A welcome hero, decorative totals and a prominent account card would push the work away.

## Pick the structure

| Work | Stable region | Changing region | Narrow adaptation |
| --- | --- | --- | --- |
| Inbox, library, tickets | Search, filters and list | Selected item, actions near title | Push detail; Back restores selection and scroll |
| Editor, IDE, creative tool | Document tabs, tools, save state | Canvas and contextual inspector | Collapse inspector first, keep document and undo reachable |
| Analytics | Scope, date, unit, freshness | Comparison chart then source rows | Prioritize key columns, scroll only table; give chart a text summary |
| Settings | Categories and search | Labeled groups with consequences beside controls | One category per screen; keep pending edits when navigating |
| Mobile capture | Current step and cancel | Input or preview, then confirmation | Keep action above keyboard and safe area; preserve draft on interruption |

Use native controls and platform shortcuts where available. Desktop: respect title-bar drag regions, window controls, right-click alternatives and resizable panes. Mobile: respect system Back, dynamic type and touch; never require a swipe without a visible alternative. Use the platform's accessibility names, roles and states.

## Assemble one working screen

1. Start with the hardest real record. Lay out navigation → task bar → work area → contextual details. Remove any region with no job. Put frequent commands in reach and rare ones in a labeled menu. Distinguish current navigation, selected record and keyboard focus.
2. Start with system sans 14–16 px, headings 20–28, tabular figures and 8 px spacing increments. Try 36 px pointer rows or 44–48 touch targets. Use 6–10 px radii on inputs, shadows only on floating layers. A quiet default: canvas #F5F7FA, pane #FFFFFF, ink #172033, secondary #526079, action #1947B8 with white text. Reserve saturation for the action or current selection. Keep the actual data visually stronger than panel chrome.
3. Bind selection to a stable ID, not row number. When filtering removes it, clear stale details. On narrow screens preserve the same state across list and detail. For a modal, move focus inside, confine it while open, support cancellation and return focus to the trigger. Keep ordinary inspectors non-modal.
4. Model pending, ready, empty and failed separately. No records → create or import. No matches → clear filters. Failed refresh → keep last good data marked stale and offer retry. Preserve edits on failure. Prevent duplicate writes; show saved only after confirmation. Prefer undo for reversible actions and explicit consequences for irreversible ones.

## Web renderer pattern

For a full-window tool, pin the toolbar by giving only the work area vertical scrolling. For embedded tools use the parent's allotted height instead of viewport height. Use equivalent flexible tracks in native layouts.

```css
.workspace {
  display: grid;
  block-size: 100dvh;
  grid-template-rows: auto minmax(0, 1fr);
}
.toolbar { display: flex; flex-wrap: wrap; gap: .5rem; }
.panes { display: grid; min-block-size: 0; grid-template-rows: minmax(0, 1fr); }
.panes > * { min-inline-size: 0; overflow: auto; }
@media (min-width: 62rem) {
  .panes { grid-template-columns: 16rem minmax(0, 1fr); }
}
```

Place `.toolbar` and `.panes` directly inside `.workspace`. Below the breakpoint render only the active pane with a Back action, not two stacked scrollers. Check the last row, keyboard navigation, long names, resizing during edits, failed save and retry. For PC-only tools test minimum, normal and wide windows plus display scaling. For touch test rotation and the open keyboard.
