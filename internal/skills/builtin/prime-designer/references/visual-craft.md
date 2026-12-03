# Set type, color and space with real content

**Start in the existing system.** Collect a nearby screen, a real heading, the longest label, one ordinary record and one failure or empty state. Reuse its spacing and controls when adding a feature. For a new system, set one example of each role before extending it across the project.

| Decision | Set it on the draft | Check it on real material |
| --- | --- | --- |
| Type | Choose one readable text family. Add a display face only where the title or subject benefits. Use tabular numerals for comparable numbers. | Try the user's actual alphabet, punctuation, price and longest title. Inspect fallback fonts, line breaks and missing glyphs. |
| Alignment | Choose a shared edge for title, body and action. Give captions a precise relationship to the media they describe. | Trace the edge through the page. Unrelated elements should still look separate. |
| Space | Put the smallest gap within a unit, a larger gap between peers, and a clear break between sections. | Remove the borders temporarily. Grouping and reading order should survive. |
| Color | Name roles such as canvas, ink, action, error and focus. Apply one accent to a specific job. Pair error color with text or an icon. | Measure the actual foreground against the surface in every state, including hover. For text over an image, check its lightest and darkest possible crop or give the text its own surface. |
| Media | Decide whether the viewer must recognize the whole object or inspect a detail. Set the crop and preserve the focal point across sizes. | Check hands, faces, products and captions at the narrowest size. Give informative images a text alternative. |
| Controls | Match the element to its behavior. Name buttons with verbs and use links for destinations. Put labels on fields and return focus when a dialog closes. | Complete the primary task with a keyboard. Look for an obvious focus indicator, specific feedback and a way to recover after failure. |

Choose bundled fonts from `assets/fonts/` when the project needs a local face. Use the actual available weights, an appropriate fallback and the accompanying license when redistributing. In a brand project the supplied type system wins.

**Example.** In an archive with a long exhibition title, give the title a flexible column and let the year occupy a narrow aligned column. At a small width put the year on its own line. Inspect a two-line title next to a one-line title. Both dates should remain easy to find.

For a new screen, work from a first viewport into the full scroll. Follow the subject with the detail needed for the next decision. Reserve new section treatments for real changes of content or task.
