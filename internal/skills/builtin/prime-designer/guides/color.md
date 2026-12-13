# Choose color by role

Keep the product's established colors first. Identify the busiest surface and most important decision. Build it in grayscale, then use an accent to reveal that decision. Pick one row, not a different palette per section.

| Use | Canvas | Surface | Ink | Secondary | Action | On action |
| --- | --- | --- | --- | --- | --- | --- |
| Focused workspace | #F5F7FA | #FFFFFF | #172033 | #526079 | #1947B8 | #FFFFFF |
| Dark editor | #101419 | #1B222B | #F1F5F9 | #AEC0D4 | #89C9FF | #101419 |
| Editorial, craft | #F7F2E8 | #FFFCF5 | #29251F | #655C50 | #87331F | #FFFFFF |
| Outdoor, wellness | #F1F6EF | #FFFFFF | #132F24 | #496256 | #126345 | #FFFFFF |
| Gallery, luxury | #191816 | #252321 | #FAF7ED | #C4BDB0 | #E9C990 | #231B0F |
| Playful consumer | #FFF6F0 | #FFFFFF | #281633 | #6C506D | #8127A6 | #FFFFFF |

Store these as semantic tokens. On the light workspace try a #66758C input edge, #12378E hovered action and #1947B8 focus outline with a 3 px surface gap. For dark mode redefine every role; do not invert media. If a brand yellow fails as a link, use it as a fill with dark ink and choose a darker link color.

```css
.primary { color: var(--on-action); background: var(--action); }
.primary:enabled:hover { background: var(--action-hover); }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
```

Check actual composited colors, including translucent layers and hover. Target 4.5:1 for normal text, 3:1 for large text and meaningful controls against neighbors. Contrast ratio = (lighter relative luminance + .05) / (darker + .05). Use a contrast inspector, not visual guesses. Keep secondary text readable. Over photography, move text to a quiet solid region if the crop changes contrast.

Give errors a message and recovery, selection a marker, links an underline and chart series labels or line patterns. Test grayscale, light and dark states. If everything looks clickable, remove accent from static labels before adding another hue.
