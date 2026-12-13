# Animate a change of state

Name the event and end state first. A pressed button needs feedback, a newly opened pane needs orientation, and a completed save needs a persistent result. Never delay the action until animation ends. Respect platform motion settings.

| Event | Starting recipe |
| --- | --- |
| Pointer press | Immediate color shift, 100 ms return |
| Context menu | Fade and travel 4 px from anchor over 140 ms |
| Inspector opens | Travel 8–12 px from its edge over 200 ms, ease out |
| Dismissal | Reverse over 120–160 ms; move focus immediately |

For a web dialog, use native `showModal()` and `close()` for focus and dismissal. Animate only entry so a rapid close never leaves an invisible blocker.

```css
@keyframes reveal {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: no-preference) {
  dialog[open] { animation: reveal 180ms cubic-bezier(.2,.8,.2,1); }
  .save { transition: background-color 120ms ease-out; }
}
```

Keep the final state readable without CSS animation. Avoid moving labels under the pointer, looping decoration beside text, and transitions on every property. Test rapid toggles, Escape, keyboard focus return, reduced motion and a slow device. If movement stutters, inspect frame timing and remove layout changes or large live blur first.
