# Fit type to the reading task

Try the longest real heading, a paragraph, numbers and a compact control in the actual language before selecting fonts. Use project faces first. One family can carry all roles; add another only to distinguish a job.

| Job | Pair | Starting size / line height |
| --- | --- | --- |
| Dense tool | System sans + JetBrains Mono for code only | 14/20 rows, 20/26 titles |
| Reading | Lora titles + system sans body | 36/42 titles, 18/28 body |
| Research | System sans labels + IBM Plex Serif prose | 14/20 labels, 18/30 prose |
| Technical exhibit | Tektur Medium short title + system sans | 48/52 title, 16/24 body |
| Gallery | Poiret One on large high-contrast titles + system sans | 64/72 title, 16/24 labels |

Use size and spacing before adding weights. Keep prose around 55–75 characters wide; let tables use more space. Align figures by decimal or end edge. Never reduce all labels to fit one translation.

```css
.title { font-size: clamp(2rem, 1rem + 4vw, 5rem); line-height: 1.1; text-wrap: balance; }
.prose { max-inline-size: 68ch; line-height: 1.6; }
.amount { font-variant-numeric: tabular-nums; text-align: end; }
.identifier { overflow-wrap: anywhere; }
```

Use local fonts from `assets/fonts` under the skill directory only when needed. Verify license and notices, copy required weights into project assets, use relative URLs and `font-display: swap` on web. Never ship a local machine path. Check rendered fonts rather than the declared stack: test Cyrillic including Yo, currency, punctuation, bold and italic. Check fallback loading, 200% zoom and enlarged system type. If the last word hangs alone, edit copy or measure before forcing a line break. If accents clip, inspect line height and fixed ancestors.
