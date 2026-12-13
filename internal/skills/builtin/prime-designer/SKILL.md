---
name: prime-designer
description: Use when building, redesigning or reviewing websites, landing pages, web apps, desktop UI, responsive layouts, typography, themes, brand identities, posters, graphics, animation or 3D scenes, including visual variants, accessibility issues, clipping and overlap.
---

# Prime Designer

Design for a specific person doing a specific thing. Let them see or try the subject before asking them to believe a claim. Use the user's language for the result, not necessarily English. Everything needed to make design decisions is here.

## Start here

- **Build or redesign:** follow steps 1–5. Implement the working result in the project's stack. A plan or a screenshot alone is not a working website.
- **Small repair:** reproduce the exact failure, use the diagnosis table in step 5, fix the cause and retest. Preserve the rest of the design.
- **Review only:** run step 5 without editing. Report location, condition, impact, fix and retest for each issue. Separate blockers from personal taste.
- **Ideas or variants:** use steps 1–2. Give the requested count and format, or three directions if the count is open. Keep content comparable. Change the focal object, reading order and interaction, not just colors, unless comparing palettes. Recommend one and explain its tradeoff. If asked to build too, implement it.
- **Artwork, motion or 3D:** use step 1 and the final section.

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

### Worked example: let visitors test a typeface

The product is the lettering, so give it the most area. The controls change the specimen directly. This example teaches structure and behavior, not a default theme. For a store, change the product view and selection instead; for a report, update the chart and its accessible summary.

Save the three blocks together as `index.html`, `specimen.css` and `specimen.js` to run the example without dependencies.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Type proof</title>
  <link rel="stylesheet" href="specimen.css">
  <script defer src="specimen.js"></script>
</head>
<body>
  <main class="proof">
    <header>
      <h1>Type proof</h1>
      <button type="button" id="reset">Reset sample</button>
    </header>
    <p id="sample" dir="auto">After the rain</p>
    <div class="controls">
      <label>Sample text
        <input id="copy" value="After the rain" maxlength="80">
      </label>
      <label>Typeface
        <select id="face">
          <option value="serif">Serif</option>
          <option value="system-ui">Sans serif</option>
          <option value="monospace">Monospace</option>
        </select>
      </label>
    </div>
  </main>
</body>
</html>
```

The frame grows with the words. A minimum height steadies short samples; no fixed height clips a long one. The second control gets a stable track only when room permits.

```css
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #f5f2e9;
  color: #24231f;
  font: 1rem/1.5 system-ui, sans-serif;
}
.proof {
  width: min(72rem, 100% - 2rem);
  margin: clamp(1rem, 5vw, 5rem) auto;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
}
h1 { margin: 0; font-size: 1.25rem; }
#sample {
  display: grid;
  align-items: center;
  min-height: 2.6em;
  margin: 1.5rem 0;
  padding-block: .3em;
  border-block: 1px solid;
  font: clamp(2.5rem, 1rem + 9vw, 9rem)/1.08 serif;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.controls, label { display: grid; gap: .5rem; min-width: 0; }
.controls { gap: 1.25rem; }
input, select, button {
  min-width: 0;
  min-height: 2.75rem;
  font: inherit;
  color: inherit;
  background: transparent;
  border: 1px solid;
  padding: .5rem .75rem;
}
button { cursor: pointer; }
button:hover { background: #24231f; color: white; }
:focus-visible { outline: 3px solid #194bd3; outline-offset: 3px; }
@media (min-width: 40rem) {
  .controls { grid-template-columns: minmax(0, 1fr) 14rem; }
}
```

Keep one source of truth. Render from the controls on load, edits and reset. Render typed text as text, never as markup. Clearing the input should have a defined result.

```js
const copy = document.querySelector('#copy');
const face = document.querySelector('#face');
const sample = document.querySelector('#sample');

function renderProof() {
  sample.textContent = copy.value.trim() || copy.defaultValue;
  sample.style.fontFamily = face.value;
}

copy.addEventListener('input', renderProof);
face.addEventListener('change', renderProof);
document.querySelector('#reset').addEventListener('click', () => {
  copy.value = copy.defaultValue;
  face.selectedIndex = 0;
  renderProof();
});
renderProof();
```

**Check the example:** type a long unbroken word, switch to monospace, clear the field and activate Reset sample with the keyboard. The word wraps inside the rules, the type changes, clearing restores the default preview and reset restores both controls. If any step fails, fix that before polishing.

### Adapt the code to real pages

- **Repeated items:** use `grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr))` on a grid with a gap. Test one item as well as many. If a lone item becomes absurdly wide, cap the item width or use `auto-fill` to retain empty tracks.
- **Product photography:** reserve intrinsic `width` and `height`. Use `object-fit: cover` with `object-position` on a bounded crop only when losing edges is acceptable. For packaging, diagrams or complete products use `contain`. Use `srcset` and `sizes` matching the rendered slot. Load the primary image promptly; lazy-load below the fold. Describe meaningful images; use empty alt for decoration.
- **Navigation:** links change location; buttons change state. For a collapsible menu, synchronize `aria-expanded` with visibility, connect the button via `aria-controls`, support Escape and return focus. Never rely on hover for the only path. Keep focus visible and touch targets around 44 px.
- **Forms:** keep labels visible. Connect field errors with `aria-describedby`, mark invalid fields, preserve input and focus the first error. Prevent duplicate submission while pending. Announce success only after confirmation. Show retry on failure. Never simulate a completed transaction.
- **Data:** distinguish initial loading, stale data refreshing, no records, no matches and request failure. Keep usable results during refresh. Offer create, clear filters or retry as appropriate. For comparisons use aligned units and `font-variant-numeric: tabular-nums`.
- **Motion:** tie each transition to an event. Try 100–160 ms for feedback or 180–280 ms for panels. Prefer opacity and transform over animated layout. Test interrupted transitions and `prefers-reduced-motion: reduce`. Keep essential content visible without animation.

## 5. Inspect, diagnose, fix and repeat

Run the actual site with its required services. Use a real browser, not just a build log. Inspect an unzoomed overview first, then details. For responsive sites try a phone, a mid-size layout and a wide screen, plus both sides of any suspect breakpoint. For desktop-only apps use the minimum supported window, typical and wide windows, and system scaling instead.

1. **Look for three seconds.** What is this? What matters first? What can I do? If the answers are unclear, change content or composition before color.
2. **Look at the full page.** Compare left edges, intervals, image crops and the rhythm between sections. At thumbnail size, is there one clear focal point per scene? If the logo disappeared, what would still identify this product?
3. **Use it.** Complete the main task, go back, repeat with keyboard only, trigger an error and recover. Test empty and long content, a slow or failed resource and zoom. Check console and network failures. Verify actual outcomes, not only clicks.
4. **Fix the biggest visible or functional issue first.** Retest the original case and neighboring sizes. Compare the same view before and after.

| Symptom | Inspect | First repair |
| --- | --- | --- |
| Looks like a generic template | Replace the brand name mentally | Replace generic claims or decorative mockups with an actual product interaction, artifact or result |
| Everything competes | Count filled buttons, oversized headings and bright badges | Keep one primary action per decision; soften secondary controls and remove redundant labels |
| Feels like boxes inside boxes | Hide borders and shadows temporarily | Rebuild groups with alignment and spacing; restore only necessary boundaries |
| Looks empty yet hard to scan | Compare distances within and between groups | Pull related labels closer; enlarge useful media rather than filling gaps with trivia |
| Heading leaves one awkward word | Check font loading and available line length | Edit copy, adjust measure or use `text-wrap: balance`; avoid hard breaks tied to one viewport |
| Page scrolls sideways | Find the first child wider than its parent | Check fixed widths, `100vw`, unbroken text and grid minima. Use `min-width: 0` on shrinking children. Never hide overflow on the entire page to conceal a bug |
| Menu cut off despite high z-index | Inspect clipping ancestors and stacking contexts | Move the overlay to a safe layer and reposition near viewport edges |
| Last row unreachable | Find the scroll owner and sticky controls | Let flex ancestors shrink with `min-height: 0`; reserve space under fixed bars |
| Page jumps as it loads | Compare before and after fonts and images arrive | Reserve media dimensions, match fallback font metrics and keep pending states stable |

Deliver the requested result, not a process diary. State what was actually checked and any concrete limitation. If the browser or export could not be opened, say so. A passing build alone does not establish visual quality.

## Other visual deliverables

- **Poster or slide:** choose one thesis, final size, margins and reading order. Verify names, dates, venue and legibility at viewing distance. Confirm bleed and color profile for print.
- **Identity:** start with the silhouette. Test the mark small, in one color, on light and dark surfaces and without a presentation mockup.
- **Animation:** storyboard distinct visual beats. Establish timing before detailed rendering. Allow time to read captions. Check sound sync, clipping and repeated loop seams.
- **3D:** block the subject with simple forms and set the camera first. Separate planes with lighting, ground objects with contact shadows and distinguish materials by roughness and reflection. Check intersections and framing in a draft render.
- **Delivery:** open the exported file itself. Check dimensions, format, fonts, transparency, cropping and all requested variants. Play time-based media end to end.
