# Repair and deliver the asset

Confirm the consumer, units, axes, pivot and required files. Inspect the evaluated mesh and preserve a separate editable source. Measure world bounds before export and after loading. Never overwrite the original to test round trips.

| Destination | Prepare | Verify after reopening |
| --- | --- | --- |
| Blender source | Named parts, usable hierarchy, modifiers, packed or relative resources | Open a copy with asset dependencies available; inspect missing paths and camera |
| Web or game GLB | Supported PBR channels, baked procedural detail, named root and clips | Target viewer, dimensions, normals, textures, animation and draw calls |
| FBX pipeline | Confirm importer convention, units, skeleton and action ranges | Bind pose, root orientation, scale and first/last keys |
| OBJ | Geometry, UV and normal data as needed, MTL and images alongside | Load from delivery folder, verify axis and declared units |
| Printing | Watertight solid, known wall and fit requirements, 3MF or STL as requested | Slicer dimensions, layer preview, support, internal cavities and thin features |

## Diagnose before modifying

- Missing faces: inspect orientation and backface culling, then check for open edges. Recalculate consistent outward normals for a closed exterior, preserving intended cavities. Do not fill designed openings or turn on double-sided rendering to conceal reversed faces.
- Flicker: isolate overlapping coplanar faces or duplicate objects. Weld only vertices meant to coincide, with a threshold smaller than intentional gaps. Check seams and shape keys afterward.
- Dark ripples: inspect non-planar polygons, narrow triangles, intersecting bevels and split normals. Compare flat shading and the exported triangulation. Preserve silhouette and smooth transitions before reducing density.
- Heavy runtime mesh: measure evaluated triangles, texture memory, material slots and draw calls. Simplify hidden detail first. Compare each level of detail at its switching distance and check the outline in motion. Keep collision proxies separate from visible geometry.
- Print failure: check disconnected shells, self-intersections, zero-area faces, wall thickness and clearances for the chosen process. Inspect a section through the narrowest wall. A closed mesh alone does not guarantee printability. STL has no reliable unit metadata.

Export only intended objects, excluding construction guides and unrelated scene items. Reimport into a clean temporary file or independent viewer, never reset a live session. Check a known dimension, contact point, signature silhouette, material and moving part. If the target runtime is unavailable, state what was checked instead and what remains unverified.
