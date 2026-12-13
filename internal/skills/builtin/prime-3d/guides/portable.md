# Modeling outside Blender

Choose the representation first. A dimensioned part with holes and tolerances belongs in parametric CAD. An editable character needs polygon loops and a rig. A browser viewer needs a tested runtime asset. A scan or Gaussian splat is not a substitute for an editable mesh.

## Procedural OBJ with standard Python

From the disk skill directory returned by `view`, run `python scripts/vessel.py study.obj` with an unused writable output path in the project instead of writing to the installed skill directory. The script uses exclusive creation. Use absolute paths when working directories differ. No Blender or third-party library is required. This is a geometry example, not a universal object generator.

1. Copy the script into the project before adapting it. Inspect the list of radius, elevation and relief samples in millimeters. Start with the defining contour. Maintain a distinct interior wall and floor. Keep radius greater than relief. Keep the profile simple and non-crossing.
2. For each profile sample, sweep a ring. For sixteen ribs use 128 segments for eight samples per rib. Adjacent rings share vertex indices. Connect the last sample back to the first, not to an extra duplicate vertex. Cap only planar closed ends. Reverse the underside winding.
3. Reopen the result. OBJ indices start at one; a valid face references existing positions. For this closed connected shell expect every directed edge to occur once with one reversed partner. Check for zero-area triangles and intersections separately. Expect spans of 0.104, 0.104 and 0.144 in Z-up coordinates. OBJ has no reliable unit declaration: explicitly tell the importer the coordinates represent meters. No UVs, textures or rig are included.

## Other pipelines

- CAD: constrain a dimensioned sketch, extrude or revolve a solid, pattern repeated details, then fillet. Change one driving dimension and regenerate. Check sections and units; provide the editable source and STEP when needed. A renamed triangle mesh is not a parametric solid.
- Web or engine: preserve a single consistent root transform, set the intended pivot, inspect bounds after import, then fit the camera. Check backface culling, tangent normals, lighting and animation in the target renderer. Measure performance with the expected number of instances.
- Generated assets: only use tools actually enabled and permitted. Confirm before uploading private images or consuming credits. Ask for one coherent object with silhouette, proportions, materials and exclusions. Inspect all sides, scale from bounds, repair or rebuild failures and verify usage rights. Never call raw output production-ready without testing.
