# Inspect and repair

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
