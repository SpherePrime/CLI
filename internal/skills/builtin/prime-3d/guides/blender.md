# Blender: build, inspect, correct

## Connect without disturbing the file

1. Discover the Blender tools and read the server instructions. Run `get_addon_status` once, then `get_scene_info`. Check version, active mode, selected names, existing camera and units. If disconnected, ask for the add-on server or use an available local Blender process on a separate file. Never claim a live edit from a generated script.
2. Before changing an existing model inspect it with `look`. Keep an untouched source. Duplicate both object and mesh data before editing shared geometry. Avoid global delete, factory reset, global orphan purge or changing the user's selection to make a script work. Avoid changing mode during someone else's edit. Use a named collection, direct data API and small `execute_blender_code` calls. Print created names; Blender may add suffixes.
3. Set dimensions deliberately. Inspect `bpy.context.scene.unit_settings.scale_length`. For metric scenes divide meters by meters per unit. Check evaluated world bounds including children, modifiers and negative scale. Put the origin at the intended hinge, grip or base before animating. Do not apply transforms blindly to rigs or shared data.

## Worked example: fluted ceramic vessel

Only run this for the example or a related request. Replace the path with the actual `<skill_directory>` returned by `view` plus `scripts/vessel.py`. Blender must see that same file. On a remote host transfer the inspected script with permission or use the code directly. Each run creates a new object; never retry blindly.

```python
import bpy, runpy
study = runpy.run_path(script_path)
obj = study['add_to_blender']()
bpy.context.view_layer.update()
print(obj.name, obj.users_collection[0].name, tuple(obj.dimensions))
```

The script assumes one unit per meter. Its cross-section runs from the foot up the outside, across the lip and down the inside. Each row is radius, elevation and flute amplitude in millimeters. The modulo wraps each ring once. The two disks close the underside and interior floor, not the mouth. The inner profile is independent: changing the outside requires another clearance check. Expect 104 × 104 × 144 mm, 16 flutes and an open neck. If the scene already has objects near the origin, place the study in a clear region before inspection.

## Verify in layers

- Use `look` with `mode=angles`, `shading=solid`, target the returned object name and choose front, right, top and three_quarter. Check the footprint, open rim, wall profile and negative spaces. If faceted in silhouette, increase profile samples near bends. Smooth shading cannot fix an angular outline.
- Inspect `wireframe` for pinching, doubled surfaces and uneven density. For a closed shell, use this base-mesh check in the same scope as `obj`. On modified geometry inspect the evaluated mesh too.

```python
import bmesh
bm = bmesh.new()
try:
    bm.from_mesh(obj.data)
    print(len(bm.verts), len(bm.faces),
          sum(not e.is_manifold or not e.is_contiguous for e in bm.edges),
          bm.calc_volume(signed=True))
finally:
    bm.free()
```

For this study expect 3584 vertices, 3458 faces, zero flagged edges and positive local volume. These checks do not prove wall thickness or rule out self-intersections. Inspect sections for printing.

- Check shaders with `look` in material or rendered shading; use camera mode for framing only after confirming the intended camera. Look up nodes by type, not localized names. Inspect runtime RNA options before setting version-dependent values. Do not assume a material preview equals final lighting.
- Keep an editable copy. Save only to an agreed new path. For temporary probes remove only tracked objects and their now-unused data, then verify the initial scene and selection. Never remove by a broad name prefix.
