# Verify the delivered surface

Choose one row for each requested output. A browser audit applies to a running web surface. A concept can be judged against the brief before there is an implementation.

| Output | Inspect or exercise | Evidence to keep |
| --- | --- | --- |
| Concepts or style variants | Compare all requested options with the same brief. Point to a difference in focus and reading order for each. Check the content and constraints against the brief. | The actual concepts, sketches or compositions in the requested format. |
| Still, poster or print piece | Open each final export at delivery size and as a thumbnail. Check exact copy, dimensions, crop, edges, type and color profile where specified. | Filename, size and any actual export issue. |
| GIF or 3D scene | Play through a loop or complete the manipulation. Try pause, reversal or reset as applicable. Inspect the reduced-motion or static equivalent. | Export or scene state plus the observed outcome. |
| Local component repair | Reproduce the original issue, fix it, retry the same content at the failing size and a nearby size. | Before and after state, original trigger and width. |
| Native or desktop-only UI | Use the actual window at its supported minimum and typical working size. Try keyboard access and the primary flow. For an embedded web renderer also test changed platform-specific behavior in the host if relevant. | Window size, action and observed result. |
| Responsive site or full redesign | Open at narrow, intermediate and wide widths. Check the primary task and changed controls with pointer and keyboard. Try long content, empty/error states, text enlargement and any supported alternate theme. | Overview screenshots and a reproduced result for each important flow. |

## Look at the actual result

Start at normal scale. Find the subject, read the title and locate the intended action or next fact without scanning the whole screen. Trace alignment and grouping. Check surprising gaps, stock-looking filler, accidental collisions and off-center crops. Use a close-up only for details that are ambiguous. A passing build cannot reveal those problems.

Check text on its rendered background. WCAG AA specifies 4.5:1 for ordinary text and 3:1 for qualifying large text. Check focus indicators and meaningful control boundaries too. Test key actions by keyboard. Check pointer target sizes and spacing, and check reflow of ordinary web content at 320 CSS px. Keep two-dimensional content such as maps locally scrollable if needed. [Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Pointer targets](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) · [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

## Bundled web audit

From the materialized skill's `scripts` directory, with a running page or an absolute path to a local HTML file, use the commands below. Replace the example URL, window sizes and output directory for the project. Install dependencies here on first use. If Chromium, Chrome and Edge are unavailable locally, install the Playwright browser with `npx playwright install chromium`.

```sh
npm ci
node audit.mjs http://localhost:5173 --viewports 390x844,768x1024,1440x900 --out "/absolute/path/to/qa-report"
```

For desktop web renderers set supported desktop sizes explicitly. For a full responsive sweep, omitting `--viewports` runs the built-in set from 320 to 1920 px. Use `--dark` when a dark scheme is supported and `--reduced-motion` to test that preference. Open the screenshots and inspect the warnings, console errors and failed requests in `report.md` or `report.json`. Exit 0 means no automated errors. Exit 1 after a run means findings to inspect. Exit 2 indicates setup or runtime failure.

In Prime Desktop, when `browser_run` is available, put the input, action, assertion and relevant screenshot in one repeatable scenario. Otherwise use the browser or native tools available. For manual DOM checks inject `scripts/layout-audit.js` into the open page and call `window.__designAudit()`. If rendering is unavailable, state which visual or interaction check remains open.

Fix broken flows, inaccessible controls, missing facts or clipped essential content before calling a design ready. Repeat the check that exposed the issue and inspect adjacent states. Keep [the report](review-report.md) proportional to the change.
