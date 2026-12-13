# Establish spacing and depth

Find common edges in the existing UI. Align titles, controls and content to those edges. Try these logical pixels when no design system exists; adapt to font metrics and input method.

| Relationship | Dense desktop | Touch or public page |
| --- | --- | --- |
| Label to value | 4 | 6–8 |
| Adjacent controls | 8 | 12 |
| Padding inside a group | 12–16 | 16–24 |
| Separate groups | 24 | 32–48 |
| Control height minimum | 32–36 | 44–48 |

Group with proximity first. If removing a border makes ownership unclear, restore one separator instead of wrapping every field in a card. Reserve a shadow for an overlapping layer. If an inset surface follows a rounded parent, start with inner radius = outer radius minus padding, never below zero.

```css
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
.field { display: grid; gap: .375rem; min-inline-size: 0; }
.popover { padding: 1rem; border-radius: 12px; box-shadow: 0 8px 24px rgb(15 23 42 / 14%); }
```

Compare sibling baselines at actual size. For an icon button center a 16–20 px glyph inside the full target; adjust optical centering without shrinking the hit area. Test long translated labels, enlarged text, smallest window and a floating menu near each edge. If space runs out, wrap controls or move rare actions into a menu before shrinking text.
