# Repair one layout defect

1. Reproduce the reported symptom in the original screen and state. Capture the window size and the value that breaks it. For a desktop-only product start at its supported minimum and usual desktop width.
2. Find the first box that becomes too small or grows too wide. Inspect the text, its immediate parent and the track that contains them. Toggle the suspected rule to confirm the cause.
3. Fix at the smallest shared component that owns the bad constraint. Keep the original reading order and preserve the user's access to full names, prices and identifiers.
4. Retry the original case, a normal case and a nearby width on either side of the break. If the component is shared, check another use. Expand testing when the change affects a shared grid or token.

| Symptom | Inspect | Typical repair | Prove it |
| --- | --- | --- | --- |
| Long name pushes the price off screen | Flex child's automatic minimum, fixed grid tracks, unbroken strings | Let the text track shrink with `minmax(0, 1fr)` or `min-width: 0`. Wrap the name. If compact design demands truncation, expose the full value on focus or activation. | Paste a long identifier, resize, then copy or read it in full. Price stays aligned. |
| Second line disappears | Fixed height, line clamp, clipping parent | Let the text set the height. Pin the icon to the first line if that preserves the alignment. | Try two and three lines at increased text size. |
| Sticky header covers a result | Scroll container, sticky inset, scroll padding | Reserve the actual header height in the scrolling container. | Follow an anchor and tab to a field below it. |
| Popup opens off screen | Placement boundary, stacking context and scrollable ancestors | Flip or shift to the available side. Constrain its height and scroll the contents. | Open near each edge, reach the last option and dismiss by keyboard. |
| Image jumps or crops out the subject | Intrinsic size, aspect ratio, fit and focal point | Reserve space before load. Use containment for diagrams and deliberate crops for photos. | Reload and compare narrow and wide frames. |
| Modal loses the triggering button | Focus moves behind it or returns to the page root | Set opening focus, contain it while modal and restore it on close. | Open, traverse, escape and continue in order. |

**Try a hostile string.** Paste `CAMERA_SERVICE_PART_NUMBER_2026_REPLACEMENT_ASSEMBLY`, a long translated label, or a filename with its extension. Try the actual failure first. Keep horizontal scrolling local to tables or canvases that genuinely require two axes. Hiding overflow on the entire page can hide the evidence along with the content.
