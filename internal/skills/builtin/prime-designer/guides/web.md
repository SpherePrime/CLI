# Design a public page

## 1. Decide what deserves attention

Inspect the current result, routes, data, assets, fonts, shared components and constraints. Preserve working flows and brand rules. Ask only for missing facts that would materially change the deliverable. When style is open, choose one.

Before coding, identify four things: the visitor, their immediate question, the strongest visible answer, and the next action. Example: a commuter needs to know whether a repair shop can fix a wheel today. Show actual available times beside the service, then let them choose a slot. A photo of a smiling cyclist does not answer that question.

Write the real headings and action labels now. Replace “Unlock your potential” with the actual offer. Replace “Learn more” with a destination such as “Compare frame sizes”. Keep conditions near the decision. Never invent reviews, clients, awards, availability or savings. Label demo data; show an honest empty state for missing live data.

## 2. Choose the page shape

Pick the row that matches the visitor's decision. Sketch two arrangements as simple blocks. Choose the one that gets the visitor to evidence fastest. Do not output both unless asked.

| Visitor needs to | First view | What comes next | Small-screen change |
| --- | --- | --- | --- |
| Try a tool | Editable example with a useful default and visible output | Explain one advanced use, then offer the real next step | Keep input and result together, move secondary tools below |
| Buy an object | Strong product crop beside name, price and choices | Show scale, material, fit, delivery and returns at the point of doubt | Lead with a useful crop; keep price and choices adjacent |
| Browse a collection | Search, useful categories and actual items | Filters, result count, sorting and a way back with position preserved | Move filters to a labeled disclosure; show active filters outside |
| Hire a studio | One finished project at generous scale, title and role | A contrasting project, process evidence, contact | Keep caption attached; crop each project independently |
| Compare data | Current scope, unit and time range above the actual chart or table | Aligned rows, drill-down, source and update time | Preserve key columns; scroll only the wide data region |
| Work repeatedly | Compact navigation, persistent task controls, workspace | Selection details and contextual actions | Collapse secondary panels before shrinking the work area |
| Read a story | Specific headline, short introduction and a scene-setting image | Narrow reading column, wider figures at changes of idea | Keep reading order and figure captions intact |

**Make the page belong to this subject.** Choose one detail from the work and repeat it with restraint. A print shop might use a registration mark as a section marker and show paper grain in a close crop. A train timetable might align stops along a route line and use tabular times. Neither needs a floating badge, gradient headline or a row of unrelated icons.

**Plan the whole scroll.** Give each section a question to answer. Cut sections that repeat the previous answer. Alternate scales for a reason: show the whole chair, zoom into the joint, then give exact dimensions. End with a relevant action or a clear conclusion. Do not add a generic FAQ, logo strip or newsletter just to fill space.

## 3. Set the visual rules

Use existing tokens first. For a blank project these are starting points, not a mandatory style.

- **Alignment:** share a left edge across navigation, titles and body. A deliberate full-width image may break that edge; align its caption back to the text. Keep 16–24 px side gutters on phones. Limit prose to roughly 55–75 characters per line. Give wide space to useful media and data.
- **Grouping:** try 4–8 px between a label and its value, 12–16 between related controls, 24–32 between groups. Use a larger pause between changes of topic. Group with space first, a rule or background second. Reserve cards for independently meaningful objects and shadows for raised layers.
- **Type:** start with 16–18 px body at 1.5 line height, 14–16 for dense tools, 24–36 for page headings. Large display type belongs to short titles, not every screen. Check actual line breaks before tightening tracking. Keep controls readable at 200% zoom.
- **Font choice:** use one family for reading and a second only for a distinct job. Try Lora for editorial titles, IBM Plex Serif for essays, Tektur for technical display, JetBrains Mono for code, system sans for controls. Test the actual script, currency, digits and bold weights in rendered fonts. For Cyrillic, include accented letters in the test. Local options live under `assets/fonts` in `<skill_directory>`. Verify licensing, ship only needed files with required notices, use project-relative URLs and a suitable fallback. Never reference a machine-specific path in the delivered site.
- **Color:** name roles for canvas, surface, ink, muted text, edge, action, focus and status. Start in grayscale; introduce the accent where it directs attention. In dark mode tune each role on its real surface rather than inverting photos. Aim for at least 4.5:1 normal text, 3:1 large text and 3:1 meaningful control boundaries. Pair status colors with words or symbols.
- **Images:** choose the subject, camera angle, lighting, texture, focal point and space for copy before sourcing or making an image. Use real project assets or appropriate original visuals. If no useful image exists, make the content itself the centerpiece. Do not use a gray placeholder as finished work. Keep exact text in HTML. Use one icon family and label unfamiliar actions.

## 4. Implement a complete slice

Build the hardest real screen first, including its action and result. Reuse project components and data flows. Separate structure, styles and behavior following project conventions. Start with semantic HTML and a usable narrow layout. Add columns only when the content fits. Use Grid for shared tracks, Flexbox for a row of controls, normal flow for reading. Reserve absolute positioning for overlays and decorative layers.

### Adapt the code to real pages

- **Repeated items:** use `grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr))` on a grid with a gap. Test one item as well as many. If a lone item becomes absurdly wide, cap the item width or use `auto-fill` to retain empty tracks.
- **Product photography:** reserve intrinsic `width` and `height`. Use `object-fit: cover` with `object-position` on a bounded crop only when losing edges is acceptable. For packaging, diagrams or complete products use `contain`. Use `srcset` and `sizes` matching the rendered slot. Load the primary image promptly; lazy-load below the fold. Describe meaningful images; use empty alt for decoration.
- **Navigation:** links change location; buttons change state. For a collapsible menu, synchronize `aria-expanded` with visibility, connect the button via `aria-controls`, support Escape and return focus. Never rely on hover for the only path. Keep focus visible and touch targets around 44 px.
- **Forms:** keep labels visible. Connect field errors with `aria-describedby`, mark invalid fields, preserve input and focus the first error. Prevent duplicate submission while pending. Announce success only after confirmation. Show retry on failure. Never simulate a completed transaction.
- **Data:** distinguish initial loading, stale data refreshing, no records, no matches and request failure. Keep usable results during refresh. Offer create, clear filters or retry as appropriate. For comparisons use aligned units and `font-variant-numeric: tabular-nums`.
- **Motion:** tie each transition to an event. Try 100–160 ms for feedback or 180–280 ms for panels. Prefer opacity and transform over animated layout. Test interrupted transitions and `prefers-reduced-motion: reduce`. Keep essential content visible without animation.

Run the actual site with its required services. Use a real browser, not just a build log. Inspect an unzoomed overview first, then details. For responsive sites try a phone, a mid-size layout and a wide screen, plus both sides of any suspect breakpoint. For desktop-only apps use the minimum supported window, typical and wide windows, and system scaling instead.

1. **Look for three seconds.** What is this? What matters first? What can I do? If the answers are unclear, change content or composition before color.
2. **Look at the full page.** Compare left edges, intervals, image crops and the rhythm between sections. At thumbnail size, is there one clear focal point per scene? If the logo disappeared, what would still identify this product?
3. **Use it.** Complete the main task, go back, repeat with keyboard only, trigger an error and recover. Test empty and long content, a slow or failed resource and zoom. Check console and network failures. Verify actual outcomes, not only clicks.
4. **Fix the biggest visible or functional issue first.** Retest the original case and neighboring sizes. Compare the same view before and after.
