# Design movement around a change

Write the beginning and the end in plain words. “Selecting a take moves its playhead to the cut” identifies the cause, object and destination. “Make it feel alive” needs a more specific purpose before adding motion.

| Change | How it moves | Still or reduced-motion treatment |
| --- | --- | --- |
| User opens a detail panel | Let the panel appear near the selected object. Transfer focus when ready. | Show it immediately with the same title, focus and close action. |
| A row moves after a sort | Preserve the row's identity. If the existing stack supports it, animate from old position to new position. | Reorder once and keep the selected row identifiable. |
| Data takes time to arrive | Acknowledge the action immediately. Show progress only when it represents real work. | Keep status readable as text until the content or retry action appears. |
| A diagram changes state | Move the part along its real hinge, joint or path. Let the user reverse or reset. | Switch between labeled end states. |
| An editorial sequence reveals a title | Show one authored sequence, preserve reading order, and leave the final frame legible. | Display the complete title at rest. |

Start short for small transitions, for example 160 ms for a menu. Adjust against actual input. Long travel can use more time when it helps the reader follow an object. Keep buttons responsive while animation runs. Repeated inputs must end in the latest requested state. Prefer the stack's native transition tools for ordinary controls. For DOM motion favor transform and opacity where they fit; profile expensive effects on the target device.

**Exercise the transition.** Trigger it, reverse halfway, repeat quickly, resize and switch focus. Recheck with reduced motion enabled in both the visual stylesheet and any scripted animation. Pause looping work offscreen or when the tab is hidden. Background audio starts only after the user chooses it, with a way to stop it. A muted, motion-reduced view must still convey the same content and outcome.
