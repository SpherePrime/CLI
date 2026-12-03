# Make artwork for its destination

## Poster, still image or illustration

1. Set the intended format and dimensions. Take the title, factual details, supplied art and brand rules from the brief. If a necessary event detail is missing, omit it or ask for it before producing a final that depends on it.
2. Place the focal subject and title first. Allocate space for the next fact the viewer needs. In a repair notice that might be the service offered and a contact method. Inspect a draft at thumbnail size before adding smaller type.
3. Choose assets that support the subject. Check rights, resolution and the intended crop. Use an original diagram or type-led layout if suitable pictures are unavailable. Keep literal copy as real text during editing, especially names and Cyrillic.
4. Export the requested file(s). Open each final PNG, PDF or other asset in an image or document viewer. Inspect at reading size and at full size for cut letters, clipping, unwanted transparency, poor crops and encoding artifacts. Check pixel dimensions for screen or physical size, font handling and the specified print profile for print. A browser is optional for static artwork.

## Animated image

Decide what the viewer learns between the first and last frame. Block the key poses first, then add intermediate frames. Preserve a clear silhouette at the delivery size. For an intentional loop, play through the last-to-first join twice and watch for a jump or flash. Check dimensions, total duration, file size and any destination limit on the exported file. Provide a useful still when requested or needed by the delivery surface.

The bundled Python helpers live in `assets/gif-tools/core/`. Install `assets/gif-tools/requirements.txt` into an isolated environment if using them. `gif_builder.py` assembles frames; `validators.py` exposes `validate_gif(path, is_emoji=True)` for the bundled Slack-oriented checks. Inspect the returned fields as well as playback. Use the actual destination's current limits for delivery.

## Interactive 3D

Use a scene when depth helps someone understand a shape, material or assembly. Start with a readable silhouette and camera, then add material and light. For an exploded view, spread parts along their assembly axes, attach labels to real parts and give the user reset and reassemble controls. Keep the same information available in text and a still image if the graphics context fails.

Fit the camera to the container on resize, cap rendering resolution for the target device, pause invisible work and release graphics resources when leaving the scene. Test the initial view, drag or keyboard alternative, interrupted reversal, reset, resize, reduced motion and unavailable WebGL. Inspect the fallback and controls on the real surface.
